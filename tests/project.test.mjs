import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {SAMPLE, PROJECT_GOAL, cleanProject, createLocalProjectAgent, projectSession} from '../public/project-core.mjs';
import {runProjectAgent} from '../lib/project-agent.mjs';
import {createRunHandler} from '../api/run.js';
import {Graph,ToolBST,bfs,dfs,topologicalSort,stronglyConnectedComponents} from '../public/core.mjs';

const serial=value=>JSON.parse(JSON.stringify(value));
const algorithmFrames=(logs,name)=>logs.filter(event=>event.kind==='algorithm'&&event.data.algorithm===name);
function localTrace(files=SAMPLE,options={}){
  const logs=[],agent=createLocalProjectAgent(files,event=>logs.push(event),options);
  let finished=false;
  for(let i=0;i<12&&!finished;i++)finished=agent.step();
  assert.equal(finished,true,'The local run must terminate within its bounded workflow');
  return logs;
}
test('edits an uploaded file, not a fixed sample',()=>{
  const logs=[], files={'club.html':'<link rel="stylesheet" href="./wrong.css"><h1>Chess club</h1>','green.css':'h1{color:green}'};
  const agent=createLocalProjectAgent(files,e=>logs.push(e));
  for(let i=0;i<10&&!agent.step();i++);
  assert.equal(logs.at(-1).data.verified,true);
  assert.match(logs.at(-1).data.changes[0].content,/green\.css/);
  assert.match(files['club.html'],/wrong\.css/);
  assert.ok(logs.some(e=>e.kind==='bst'&&e.data.path.length>1));
  assert.ok(logs.some(e=>e.kind==='plan'&&e.data.order.join()==='Read files,Edit file,Check result'));
});
test('rejects traversal and a circular plan before edit',()=>{
  assert.throws(()=>cleanProject({'../secret.html':'text'}));
  const s=projectSession(SAMPLE);
  assert.equal(s.act('plan',{edges:[[0,1],[1,2],[2,0]]}).ok,false);
  assert.equal(s.act('edit',{file:'index.html',content:'x'}).ok,false);
  assert.equal(s.finish().revision,0);
});
test('live provider calls tools and receives observations without replaying the sample',async()=>{
  const files={'project.html':'<link rel="stylesheet" href="broken.css"><h1>My actual file</h1>','custom.css':'h1{color:purple}'};
  const sequence=[['inspect',{}],['plan',{edges:[[0,1],[1,2]]}],['read',{file:'project.html'}],['edit',{file:'project.html',content:files['project.html'].replace('broken.css','custom.css')}],['check',{}]];
  const logs=[];let n=0;
  const fetchImpl=async(url,request)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');const sent=JSON.parse(request.body);
    assert.equal(sent.store,false);assert.equal(sent.tools.length,5);
    if(n>=3){const obs=sent.input.findLast(i=>i.type==='function_call_output');if(n===3)assert.match(obs.output,/My actual file/);}
    const next=sequence[n++];
    return Response.json({output:next?[{type:'function_call',name:next[0],arguments:JSON.stringify(next[1]),call_id:'tool'+n}]:[]});
  };
  const result=await runProjectAgent({files,prompt:'Fix my link',model:'gpt-test',apiKey:'mock',signal:new AbortController().signal,onEvent:e=>logs.push(e),fetchImpl});
  assert.equal(result.verified,true);
  assert.match(result.changes[0].content,/custom\.css/);
  assert.equal(logs.filter(e=>e.kind==='model').length,6);
});

test('a rejected replacement plan revokes earlier read and edit authorization',()=>{
  for(const args of [{edges:[[0,1],[1,2],[2,0]]},{edges:[[0,2]]},{edges:[[0,9]]},null,[]]){
    const s=projectSession(SAMPLE);
    assert.equal(s.act('plan',{edges:[[0,1],[1,2]]}).ok,true);
    assert.equal(s.act('read',{file:'index.html'}).ok,true);
    assert.equal(s.act('plan',args).ok,false);
    const content=SAMPLE['index.html'].replace('styles.css','theme.css');
    assert.equal(s.act('edit',{file:'index.html',content}).ok,false);
    assert.equal(s.finish().revision,0);
    assert.equal(s.act('plan',{edges:[[0,1],[1,2]]}).ok,true);
    assert.equal(s.act('edit',{file:'index.html',content}).ok,false);
    s.act('read',{file:'index.html'});
    assert.equal(s.act('edit',{file:'index.html',content}).ok,true);
  }
});

test('checks apply to the current revision and two edits exhaust the budget',()=>{
  const s=projectSession(SAMPLE);
  s.act('plan',{edges:[[0,1],[1,2]]});s.act('read',{file:'index.html'});
  s.act('edit',{file:'index.html',content:SAMPLE['index.html'].replace('styles.css','theme.css')});
  assert.equal(s.act('check').passed,true);
  s.act('edit',{file:'index.html',content:SAMPLE['index.html'].replace('styles.css','missing.css')});
  assert.equal(s.finish().verified,false,'A previous passing check cannot validate a new revision');
  assert.equal(s.act('check').passed,false);
  assert.equal(s.act('edit',{file:'index.html',content:SAMPLE['index.html']}).ok,false);
  assert.equal(s.finish().revision,2);
});

test('checks include secondary HTML files and preserve originals',()=>{
  const files={...SAMPLE,'about.html':'<link rel="stylesheet" href="absent.css">'};
  const s=projectSession(files);
  s.act('plan',{edges:[[0,1],[1,2]]});s.act('read',{file:'index.html'});
  s.act('edit',{file:'index.html',content:files['index.html'].replace('styles.css','theme.css')});
  const result=s.act('check');
  assert.equal(result.passed,false);
  assert.ok(result.checks.some(c=>c.file==='about.html'&&!c.passed));
  assert.match(files['index.html'],/styles\.css/);
});

test('project size uses UTF-8 bytes and invalid arguments cannot mutate files',()=>{
  assert.throws(()=>cleanProject({'index.html':'é'.repeat(5001)}),/10 KB/);
  const s=projectSession(SAMPLE);
  assert.equal(s.act('plan',null).ok,false);
  s.act('plan',{edges:[[0,1],[1,2]]});s.act('read',{file:'index.html'});
  assert.equal(s.act('edit',{file:'index.html',content:'é'.repeat(5001)}).ok,false);
  assert.equal(s.act('edit',{file:'new.html',content:'<h1>New file</h1>'}).ok,false);
  assert.equal(s.finish().revision,0);
});

test('an already cancelled project run makes no provider request',async()=>{
  const controller=new AbortController();controller.abort();let requests=0;
  const result=await runProjectAgent({files:SAMPLE,prompt:PROJECT_GOAL,apiKey:'test-key',model:'gpt-test',signal:controller.signal,fetchImpl:async()=>{requests++;throw Error('Unexpected request');}});
  assert.equal(requests,0);assert.equal(result.verified,false);assert.equal(result.revision,0);
});

test('cancellation after a model response prevents the returned edit from running',async()=>{
  const controller=new AbortController();let n=0;
  const sequence=[['inspect',{}],['plan',{edges:[[0,1],[1,2]]}],['read',{file:'index.html'}],['edit',{file:'index.html',content:SAMPLE['index.html'].replace('styles.css','theme.css')}]];
  const result=await runProjectAgent({files:SAMPLE,prompt:PROJECT_GOAL,apiKey:'test-key',model:'gpt-test',signal:controller.signal,fetchImpl:async()=>{
    const [name,args]=sequence[n++];if(name==='edit')controller.abort();
    return Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args),call_id:'c'+n}]});
  }});
  assert.equal(n,4);assert.equal(result.revision,0);assert.equal(result.verified,false);
  assert.deepEqual(result.changes,[]);
});

test('project provider requests are bounded and unsupported success is not accepted',async()=>{
  let requests=0;const logs=[];
  const result=await runProjectAgent({files:SAMPLE,prompt:PROJECT_GOAL,apiKey:'test-key',model:'gpt-test',onEvent:e=>logs.push(e),fetchImpl:async()=>{
    requests++;return Response.json({output:[{type:'function_call',name:'inspect',arguments:'{}',call_id:'c'+requests}]});
  }});
  assert.equal(requests,9);assert.equal(result.verified,false);
  assert.ok(logs.some(e=>e.kind==='error'&&e.title==='Request budget reached'));
  const unearned=await runProjectAgent({files:SAMPLE,prompt:PROJECT_GOAL,apiKey:'test-key',model:'gpt-test',fetchImpl:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:'All fixed!'}]}]})});
  assert.equal(unearned.verified,false);assert.deepEqual(unearned.changes,[]);
});

test('project reasoning is replayed only to the provider and errors never simulate success',async()=>{
  const seen=[],logs=[];let n=0;
  const result=await runProjectAgent({files:SAMPLE,prompt:PROJECT_GOAL,apiKey:'test-private-key',model:'gpt-6.2-sol',onEvent:e=>logs.push(e),fetchImpl:async(_,request)=>{
    const body=JSON.parse(request.body);seen.push(body);
    return n++?new Response('private upstream diagnostic',{status:429}):Response.json({output:[{type:'reasoning',id:'r1',encrypted_content:'opaque-test-reasoning'},{type:'function_call',name:'inspect',arguments:'{}',call_id:'c1'}]});
  }});
  assert.equal(result.verified,false);
  assert.ok(seen[1].input.some(item=>item.encrypted_content==='opaque-test-reasoning'));
  assert.ok(seen.every(body=>body.store===false&&body.parallel_tool_calls===false));
  assert.ok(!JSON.stringify(logs).includes('opaque-test-reasoning'));
  assert.ok(!JSON.stringify(logs).includes('test-private-key'));
  assert.ok(!JSON.stringify(logs).includes('private upstream diagnostic'));
  assert.ok(logs.some(e=>e.kind==='error'&&e.detail.includes('HTTP 429')));
});

test('HTTP project requests allow valid JSON escaping overhead and use the project goal',async()=>{
  const presenter='test-presenter-token',key='test-server-key';let requests=0;
  const handler=createRunHandler({env:{OPENAI_API_KEY:key,AGENTSCOPE_DEMO_TOKEN:presenter},fetchImpl:async(_,options)=>{
    requests++;const body=JSON.parse(options.body);
    assert.equal(body.input.find(item=>item.role==='user').content,PROJECT_GOAL);
    return Response.json({output:[]});
  }});
  const server=createServer((req,res)=>{
    res.status=code=>{res.statusCode=code;return res;};
    res.json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
    handler(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const body=JSON.stringify({projectFiles:{'index.html':'<p>'+ '\t'.repeat(9000) +'</p>'}});
    assert.ok(Buffer.byteLength(body)>16000,'The encoded request exceeds the previous limit');
    const endpoint=`http://127.0.0.1:${server.address().port}/api/run`;
    const denied=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','x-demo-token':'wrong'},body});
    assert.equal(denied.status,401);await denied.text();assert.equal(requests,0);
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','x-demo-token':presenter},body});
    assert.equal(response.status,200);
    const text=await response.text();const events=text.trim().split('\n').map(line=>JSON.parse(line));
    assert.equal(events.at(-1).kind,'done');assert.equal(events.at(-1).data.verified,false);
    assert.ok(!text.includes(key));assert.ok(!text.includes(presenter));assert.equal(requests,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('tool lookup and BFS frames are the actual core trace, with serializable distances',()=>{
  const logs=[],session=projectSession(SAMPLE,event=>logs.push(event));
  const result=session.act('inspect');
  const registry=new ToolBST();
  for(const name of ['inspect','edit','read','check','plan'])registry.insert(name,['inspect','plan','read','edit','check'].indexOf(name),false);
  const bstFrames=algorithmFrames(logs,'BST');
  assert.deepEqual(bstFrames.map(frame=>frame.data.snapshot),serial(registry.search('inspect',true).events));
  const graph=new Graph(4,[[0,1],[0,2],[1,3]]),traversal=bfs(graph,0,true);
  const frames=algorithmFrames(logs,'BFS');
  assert.deepEqual(frames.map(frame=>frame.data.snapshot),serial(traversal.events));
  assert.deepEqual(frames[0].data.labels,['Uploaded project','index.html','theme.css','styles.css']);
  assert.deepEqual(frames[0].data.nodeKinds,['workspace','file','file','missing']);
  assert.deepEqual(frames[0].data.edgeKinds,['contains','contains','stylesheet']);
  assert.deepEqual(frames[0].data.snapshot.distances,[0,null,null,null]);
  assert.deepEqual(result.files,['index.html','theme.css']);
  for(const group of [bstFrames,frames])for(let i=0;i<group.length;i++){
    assert.equal(group[i].data.step,i+1);assert.equal(group[i].data.total,group.length);
    assert.equal(group[i].data.groupId,group[0].data.groupId);
    assert.equal(group[i].data.tool,'inspect');
    assert.ok(group[i].data.purpose&&group[i].data.complexity&&group[i].detail);
  }
  assert.notEqual(bstFrames[0].data.groupId,frames[0].data.groupId);
});

test('workspace graph distinguishes supplied files and missing targets without granting file access',()=>{
  const files={
    'index.html':'<link rel="stylesheet" href="./theme.css"><link rel="stylesheet" href="./lost.css">',
    'theme.css':'body{color:navy}',
    'unused.css':'h1{font-size:40px}',
    'about.html':'<link rel="stylesheet" href="lost.css">'
  };
  const logs=[],session=projectSession(files,event=>logs.push(event));
  const result=session.act('inspect'),frame=algorithmFrames(logs,'BFS')[0];
  assert.deepEqual(result.files,Object.keys(files));
  assert.deepEqual(result.missing,['./lost.css']);
  assert.equal(frame.data.nodeKinds.filter(kind=>kind==='missing').length,1,'The same absent path is a single ghost node');
  const missingId=frame.data.labels.indexOf('lost.css');
  assert.ok(frame.data.edges.some(([from,to],i)=>from===1&&to===missingId&&frame.data.edgeKinds[i]==='stylesheet'));
  assert.ok(frame.data.edges.some(([from,to],i)=>from===4&&to===missingId&&frame.data.edgeKinds[i]==='stylesheet'));
  assert.equal(frame.data.edgeKinds.filter(kind=>kind==='contains').length,4);
  session.act('plan',{edges:[[0,1],[1,2]]});
  assert.equal(session.act('read',{file:'lost.css'}).ok,false);
  assert.equal(session.act('read',{file:'Uploaded project'}).ok,false);
  assert.equal(session.act('edit',{file:'lost.css',content:'body{}'}).ok,false);
  assert.equal(session.finish().revision,0);
});

test('DFS validation and Kahn ordering execute before edits, while the local rule chooses the patch',()=>{
  const logs=localTrace(),graph=new Graph(3,[[0,1],[1,2]]);
  const depthFrames=algorithmFrames(logs,'DFS'),topoFrames=algorithmFrames(logs,'TOPO');
  assert.deepEqual(depthFrames.map(frame=>frame.data.snapshot),serial(dfs(graph,true).events));
  assert.deepEqual(topoFrames.map(frame=>frame.data.snapshot),serial(topologicalSort(graph,true).events));
  const editIndex=logs.findIndex(event=>event.kind==='edit');
  assert.ok(logs.indexOf(depthFrames.at(-1))<logs.indexOf(topoFrames[0]));
  assert.ok(logs.indexOf(topoFrames.at(-1))<editIndex);
  assert.equal(algorithmFrames(logs,'SCC').length,0,'An acyclic plan does not need SCC classification');
  const decision=logs.find(event=>event.kind==='decision'&&event.data.eligible===true);
  assert.deepEqual(decision.data.candidates,['theme.css']);assert.deepEqual(decision.data.missing,['styles.css']);
  assert.ok(logs.indexOf(decision)<editIndex);
  const patchChoice=logs.find(event=>event.kind==='decision'&&event.data.tool==='edit');
  assert.equal(patchChoice.data.from,'styles.css');assert.equal(patchChoice.data.to,'theme.css');
  for(const read of logs.filter(event=>event.kind==='read'))assert.equal(read.data.content,SAMPLE[read.data.file]);
});

test('algorithm frames are immutable snapshots unaffected by later plan and file mutations',()=>{
  const logs=[],session=projectSession(SAMPLE,event=>logs.push(event));
  session.act('inspect');
  const first=algorithmFrames(logs,'BFS')[0],before=JSON.stringify(first);
  const edges=[[0,1],[1,2]];session.act('plan',{edges});
  const planFrame=algorithmFrames(logs,'DFS')[0];edges[0][1]=2;
  session.act('read',{file:'index.html'});
  session.act('edit',{file:'index.html',content:SAMPLE['index.html'].replace('styles.css','theme.css')});
  session.act('check');session.act('inspect');
  assert.equal(JSON.stringify(first),before);
  assert.deepEqual(planFrame.data.edges,[[0,1],[1,2]]);
  assert.ok(Object.isFrozen(first.data.snapshot));assert.ok(Object.isFrozen(first.data.snapshot.distances));
  assert.throws(()=>first.data.snapshot.distances[0]=999,TypeError);
  assert.throws(()=>first.data.labels.push('forged-file.css'),TypeError);
  const latest=algorithmFrames(logs,'BFS').at(-1);
  assert.equal(latest.data.nodeKinds.filter(kind=>kind==='missing').length,0);
  assert.equal(first.data.nodeKinds.filter(kind=>kind==='missing').length,1);
});

test('local cycle option executes DFS and SCC traces and blocks all reads and edits',()=>{
  const logs=localTrace(SAMPLE,{scenario:'cycle'}),edges=[[0,1],[1,2],[2,0]],graph=new Graph(3,edges);
  const depth=algorithmFrames(logs,'DFS'),components=algorithmFrames(logs,'SCC');
  assert.deepEqual(depth.map(frame=>frame.data.snapshot),serial(dfs(graph,true).events));
  assert.deepEqual(components.map(frame=>frame.data.snapshot),serial(stronglyConnectedComponents(graph,true).events));
  assert.ok(depth.some(frame=>frame.data.snapshot.type==='back-edge'));
  assert.equal(algorithmFrames(logs,'TOPO').length,0);
  for(const frame of components){
    assert.deepEqual(frame.data.edges,frame.data.snapshot.phase==='transpose'?edges.map(([u,v])=>[v,u]):edges);
    if(frame.data.snapshot.edge)assert.ok(frame.data.edges.some(([u,v])=>u===frame.data.snapshot.edge[0]&&v===frame.data.snapshot.edge[1]));
  }
  assert.ok(logs.some(event=>event.kind==='blocked'&&event.data.groups[0].length===3));
  assert.ok(!logs.some(event=>event.kind==='edit'||event.kind==='read'));
  assert.deepEqual(logs.at(-1).data,{verified:false,changes:[],revision:0,status:'blocked'});
});

test('missing CSS produces an evidence-based local decision and no fabricated repair',()=>{
  const files={'index.html':SAMPLE['index.html']},logs=localTrace(files);
  const decision=logs.find(event=>event.kind==='decision'&&event.data.eligible===false);
  assert.ok(decision);assert.deepEqual(decision.data.candidates,[]);
  assert.deepEqual(decision.data.missing,['styles.css']);
  assert.equal(logs.at(-1).data.verified,false);assert.equal(logs.at(-1).data.revision,0);
  assert.ok(!logs.some(event=>event.kind==='edit'));
});

test('live HTTP streaming and local execution expose identical genuine algorithm traces',async()=>{
  for(const scenario of ['repair','cycle']){
    const local=localTrace(SAMPLE,{scenario});
    const sequence=scenario==='cycle'?
      [['inspect',{}],['plan',{edges:[[0,1],[1,2],[2,0]]}]]:
      [['inspect',{}],['plan',{edges:[[0,1],[1,2]]}],['read',{file:'index.html'}],['read',{file:'theme.css'}],['edit',{file:'index.html',content:SAMPLE['index.html'].replace('styles.css','theme.css')}],['check',{}]];
    let requests=0;
    const handler=createRunHandler({env:{OPENAI_API_KEY:'test-key',AGENTSCOPE_DEMO_TOKEN:'test-presenter'},fetchImpl:async()=>{
      const action=sequence[requests++];
      return Response.json({output:action?[{type:'function_call',name:action[0],arguments:JSON.stringify(action[1]),call_id:'call'+requests}]:[]});
    }});
    const server=createServer((req,res)=>{
      res.status=code=>{res.statusCode=code;return res;};
      res.json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
      handler(req,res);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
      const response=await fetch(`http://127.0.0.1:${server.address().port}/api/run`,{method:'POST',headers:{'content-type':'application/json','x-demo-token':'test-presenter'},body:JSON.stringify({projectFiles:SAMPLE,prompt:PROJECT_GOAL})});
      assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/ndjson/);
      const streamed=(await response.text()).trim().split('\n').map(line=>JSON.parse(line));
      assert.deepEqual(streamed.filter(event=>event.kind==='algorithm'),serial(local.filter(event=>event.kind==='algorithm')));
      assert.deepEqual(streamed.at(-1).data,local.at(-1).data);
      assert.equal(requests,sequence.length+1);
    }finally{await new Promise(resolve=>server.close(resolve));}
  }
});
