import { Graph, bfs, dfs, stronglyConnectedComponents, topologicalSort, ToolBST } from './core.mjs';
export const SAMPLE = Object.freeze({
  'index.html': '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Campus Coffee</title><link rel="stylesheet" href="styles.css"></head><body><main class="coffee"><p class="eyebrow">SEJONG STUDENT CLUB</p><h1>Campus Coffee</h1><p>Good coffee. Better company.</p><button>See the menu</button></main></body></html>\n',
  'theme.css': 'body { margin: 0; font: 17px system-ui; background: #f8e6d2; color: #2d201b; }\n.coffee { max-width: 500px; margin: 4vh auto; padding: 30px 22px; }\n.eyebrow { color: #914322; font-size: 12px; font-weight: 700; letter-spacing: .14em; }\nh1 { font-size: clamp(32px, 7vw, 58px); line-height: .95; margin: .2em 0; }\nbutton { border: 0; border-radius: 10px; padding: 12px 17px; background: #713522; color: white; font: inherit; }\n'
});
export const PROJECT_GOAL='Find and fix the broken stylesheet link so the page loads its local CSS. Verify the result.';
export function cleanProject(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Select HTML and CSS files.');
  const entries=Object.entries(raw);
  if(!entries.length||entries.length>6)throw Error('Select one to six files.');
  let bytes=0; const safe=Object.create(null);
  for(const [name,text] of entries){
    if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}\.(html|css)$/i.test(name)||typeof text!=='string')throw Error('Only plain HTML and CSS filenames are supported.');
    bytes+=new TextEncoder().encode(text).length;
    if(bytes>10000)throw Error('Project must be 10 KB or smaller.');
    safe[name]=text;
  }
  if(!Object.keys(safe).some(n=>/\.html$/i.test(n)))throw Error('Include an HTML file.');
  return safe;
}
export function stylesheets(html){
  return [...html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').matchAll(/<link\b[^>]*>/gi)].flatMap(([tag])=>{
    const rel=tag.match(/\srel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href=tag.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    return rel&&href&&(rel[1]||rel[2]||rel[3]||'').toLowerCase().split(/\s+/).includes('stylesheet')?[{tag, href:href[1]||href[2]||href[3]||''}]:[];
  });
}
export const localPath = name => name.replace(/^\.\//,'');
const TOOL=['inspect','plan','read','edit','check'];
const labels=['Read files','Edit file','Check result'];
// JSON deliberately represents a still-undiscovered BFS distance as null.
// Each frame is independent of live state and frozen before UI callbacks see it.
function immutableCopy(value){
  const copy=JSON.parse(JSON.stringify(value));
  const freeze=node=>{
    if(node&&typeof node==='object'){
      for(const key of Object.keys(node))freeze(node[key]);
      Object.freeze(node);
    }
    return node;
  };
  return freeze(copy);
}
export function projectSession(raw,onEvent=()=>{}){
  // Objects are the upload/download format only. Indexed arrays hold the
  // working files and membership state on the algorithm/tool execution path.
  const uploaded=cleanProject(raw), names=Object.keys(uploaded);
  const files=names.map(name=>uploaded[name]),original=files.slice();
  const fileIndex=name=>{for(let i=0;i<names.length;i++)if(names[i]===name)return i;return -1;};
  const entry=fileIndex('index.html')>=0?'index.html':names.find(n=>/\.html$/i.test(n));
  const entryIndex=fileIndex(entry);
  const tree=new ToolBST();for(const name of ['inspect','edit','read','check','plan'])tree.insert(name,TOOL.indexOf(name),false);
  let revision=0, approvedOrder=[],planned=false,checked=null,blocked=false,traceGroup=0;
  const completed=[false,false,false];
  const read=new Array(names.length).fill(false);
  const emit=(kind,title,detail,data={})=>onEvent(Object.freeze({kind,title,detail,data:immutableCopy(data)}));
  function algorithmTrace(algorithm,tool,result,{purpose,complexity,labels:nodeLabels=[],edges=[],nodeKinds,edgeKinds}={}){
    const groupId=`${++traceGroup}-${algorithm.toLowerCase()}-${tool}`;
    const titles={BST:'BST tool lookup',BFS:'BFS project exploration',DFS:'DFS cycle validation',TOPO:'Topological task ordering',SCC:'Strongly connected components'};
    const events=result.events||[];
    for(let i=0;i<events.length;i++){
      const event=events[i];
      const currentEdges=algorithm==='SCC'&&event.phase==='transpose'?edges.map(([u,v])=>[v,u]):edges;
      emit('algorithm',titles[algorithm],event.message,{
        algorithm,tool,groupId,step:i+1,total:events.length,purpose,complexity,
        labels:nodeLabels,edges:currentEdges,snapshot:event,
        ...(nodeKinds?{nodeKinds}:{}),...(edgeKinds?{edgeKinds}:{})
      });
    }
  }
  function inspectGraph(){
    const nodeLabels=['Uploaded project',...names];
    const nodeKinds=['workspace',...names.map(()=>'file')],edges=[],edgeKinds=[],missingPaths=[];
    // The root describes which files the user supplied. It is not an import.
    for(let i=0;i<names.length;i++){edges.push([0,i+1]);edgeKinds.push('contains');}
    for(let i=0;i<names.length;i++)if(/\.html$/i.test(names[i]))for(const link of stylesheets(files[i])){
      const target=localPath(link.href),existing=fileIndex(target);let id;
      if(existing>=0)id=existing+1;
      else{
        let missing=-1;for(let j=0;j<missingPaths.length;j++)if(missingPaths[j]===target){missing=j;break;}
        if(missing<0){missing=missingPaths.length;missingPaths.push(target);nodeLabels.push(target||'(empty href)');nodeKinds.push('missing');}
        id=names.length+1+missing;
      }
      edges.push([i+1,id]);edgeKinds.push('stylesheet');
    }
    return {graph:new Graph(nodeLabels.length,edges),labels:nodeLabels,edges,nodeKinds,edgeKinds};
  }
  function act(name,args={}){
    try{
      const lookup=tree.search(name,true);
      algorithmTrace('BST',name,lookup,{
        purpose:'Resolve the requested tool name to its registered implementation before any action runs.',
        complexity:'O(h) lookup; O(n) worst case for an unbalanced tree. Trace snapshots add display overhead.'
      });
      const path=lookup.events.filter(e=>e.type==='compare').map(e=>e.nodes.find(n=>n.id===e.node)?.key).filter(Boolean);
      emit('bst','Find the '+name+' tool','The custom binary search tree looks up the registered tool.',{path,found:lookup.found});
      if(!lookup.found)throw Error('Unknown tool.');
      // The BST's stored value selects the implementation. Dispatch does not
      // repeat a separate tool-name lookup after the tree resolves the call.
      const toolId=lookup.value;
      if(!Number.isInteger(toolId)||toolId<0||toolId>=TOOL.length)throw Error('Invalid registered tool implementation.');
      // Replacing an unexecuted plan revokes its approval before validating
      // even the argument shape; earlier reads cannot authorize a new plan.
      if(toolId===1&&!revision){planned=false;approvedOrder=[];completed.fill(false);read.fill(false);checked=null;blocked=false;}
      if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Tool arguments must be a JSON object.');
      if(toolId===0){
        const view=inspectGraph(),traversal=bfs(view.graph,0,true);
        algorithmTrace('BFS',name,traversal,{...view,
          purpose:'Explore uploaded files and actual stylesheet references. Missing targets are visible graph nodes, never readable files.',
          complexity:'O(V + E) traversal after graph construction; O(V) auxiliary space. Trace snapshots add display overhead.'
        });
        const order=[];for(const id of traversal.order)if(id>0&&id<=names.length)order.push(names[id-1]);
        const missing=stylesheets(files[entryIndex]).map(x=>x.href).filter(p=>fileIndex(localPath(p))<0);
        emit('inspect','Explore the uploaded project','BFS starts at the uploaded-project root. Contains edges identify supplied files; stylesheet edges come from the HTML source.',{order,edges:view.edges.map(([a,b])=>[view.labels[a],view.labels[b]]),missing});
        return {ok:true,files:order,entry,missing};
      }
      if(toolId===1){
        if(revision)throw Error('Cannot replace a plan after editing.');
        if(!Array.isArray(args.edges)||args.edges.length>6||args.edges.some(e=>!Array.isArray(e)||e.length!==2||e.some(n=>!Number.isInteger(n)||n<0||n>2)))throw Error('Use task IDs 0, 1, 2.');
        const edges=args.edges, g=new Graph(3,edges),depth=dfs(g,true);
        algorithmTrace('DFS',name,depth,{labels,edges,
          purpose:'Check the proposed prerequisite graph for a back edge before allowing an edit.',
          complexity:'O(V + E) time; O(V) traversal state, plus up to O(E) returned back edges. Trace snapshots add display overhead.'
        });
        if(depth.backEdges.length){
          const components=stronglyConnectedComponents(g,true),groups=components.cyclicComponents;
          algorithmTrace('SCC',name,components,{labels,edges,
            purpose:'Identify the exact mutually dependent tasks inside the detected cycle.',
            complexity:'O(V + E) time and space, including the transposed graph. Trace snapshots add display overhead.'
          });
          blocked=true;
          emit('blocked','Circular plan blocked','DFS and strongly connected components identify the tasks in the loop.',{groups:groups.map(g=>g.map(i=>labels[i])),edges:edges.map(([a,b])=>[labels[a],labels[b]])});
          return {ok:false,error:'Circular dependency',groups};
        }
        if(!edges.some(e=>e[0]===0&&e[1]===1)||!edges.some(e=>e[0]===1&&e[1]===2))throw Error('Plan must require Read → Edit → Check.');
        const order=topologicalSort(g,true);
        algorithmTrace('TOPO',name,order,{labels,edges,
          purpose:'Use indegrees and the custom FIFO queue to derive an order that satisfies every prerequisite.',
          complexity:'O(V + E) time; O(V) auxiliary space. Trace snapshots add display overhead.'
        });
        if(order.cyclic||order.order.length!==labels.length)throw Error('The plan has no complete topological order.');
        approvedOrder=order.order.slice();planned=true;
        emit('plan','Approve the plan','Topological sort orders prerequisites before the next action.',{order:order.order.map(i=>labels[i]),edges:edges.map(([a,b])=>[labels[a],labels[b]])});
        return {ok:true,order:order.order.map(i=>labels[i])};
      }
      if(!planned)throw Error('Validate a plan first.');
      // Read/Edit/Check are task IDs 0/1/2. Reuse the order returned by Kahn's
      // algorithm to enforce completion of the preceding approved tasks.
      const taskId=toolId-2;let position=-1;
      for(let i=0;i<approvedOrder.length;i++)if(approvedOrder[i]===taskId){position=i;break;}
      if(position<0)throw Error('This action is absent from the approved task order.');
      for(let i=0;i<position;i++)if(!completed[approvedOrder[i]])throw Error('Complete earlier tasks in the approved order before this action.');
      if(toolId===2){
        const id=fileIndex(args.file);
        if(id<0)throw Error('File is not in this project.');
        read[id]=true;completed[0]=true;
        emit('read','Read '+args.file,'The tool opened the actual uploaded file.',{file:args.file,content:files[id]});
        return {ok:true,file:args.file,content:files[id]};
      }
      if(toolId===3){
        const id=fileIndex(args.file);
        if(id<0||!read[id])throw Error('Read that file before editing it.');
        if(typeof args.content!=='string'||args.content===files[id]||revision>=2)throw Error('Return a changed file; at most two edits per run.');
        let bytes=0;for(let i=0;i<files.length;i++)bytes+=new TextEncoder().encode(i===id?args.content:files[i]).length;
        if(bytes>10000)throw Error('Project must be 10 KB or smaller.');
        const before=files[id]; files[id]=args.content;revision++;
        completed[1]=true;completed[2]=false;
        emit('edit','Changed '+args.file,'The working copy was updated. Original files were not overwritten.',{file:args.file,before,after:args.content,revision});
        return {ok:true,revision};
      }
      if(!revision||!completed[1])throw Error('No edit to verify.');
      const checks=names.filter(n=>/\.html$/i.test(n)).flatMap(file=>stylesheets(files[fileIndex(file)]).map(link=>({file,link:link.href,passed:/\.css$/i.test(link.href)&&fileIndex(localPath(link.href))>=0})));
      const hasEntry=checks.some(c=>c.file===entry);
      checked={passed:hasEntry&&checks.every(c=>c.passed),checks,revision};
      completed[2]=checked.passed;
      emit('check',checked.passed?'Local stylesheet links resolve':'Some stylesheet links are missing','This check verifies local stylesheet references, not every possible requirement in the prompt.',checked);
      return {ok:true,...checked};
    }catch(e){emit('rejected','Action rejected',e.message);return {ok:false,error:e.message};}
  }
  function finish(){
    const verified=Boolean(checked?.passed&&checked.revision===revision);
    const changes=[];for(let i=0;i<names.length;i++)if(original[i]!==files[i])changes.push({file:names[i],content:files[i]});
    const data={verified,changes,revision,status:verified?'verified':blocked?'blocked':'incomplete'};
    emit('done',verified?'Edit applied and checked':blocked?'Circular workflow stopped before editing':'Run ended without passing checks','Review the preview and download changed files if you want to keep them.',data);
    return data;
  }
  return {act,finish,entry};
}
export function createLocalProjectAgent(raw,emit=()=>{},options={}){
  const s=projectSession(raw,emit);
  let found, source, css, planned=false, readCSS=false, edited=false, checked=false, finished=false;
  const decision=(title,detail,data={})=>emit(Object.freeze({kind:'decision',title,detail,data:immutableCopy({provider:'local',...data})}));
  return {step(){
    if(finished)return true;
    if(!found){found=s.act('inspect');return false;}
    if(!planned){
      const cyclic=options?.scenario==='cycle',edges=cyclic?[[0,1],[1,2],[2,0]]:[[0,1],[1,2]];
      decision(cyclic?'Propose a circular plan':'Propose Read → Edit → Check',cyclic?'The local demonstration submits an actual cyclic prerequisite graph. DFS must reject it before any edit.':'The local control rule proposes task dependencies. The harness validates and orders this graph.',{tool:'plan',edges});
      planned=s.act('plan',{edges}).ok;
      if(!planned){s.finish();finished=true;return true;}
      return false;
    }
    if(!source){source=s.act('read',{file:found.entry});return false;}
    if(!readCSS){
      const candidates=found.files.filter(n=>/\.css$/i.test(n));
      const eligible=found.missing.length===1&&candidates.length===1;
      decision(eligible?'One unambiguous replacement is available':'Local repair needs an unambiguous target',`The local replacement rule requires exactly one missing stylesheet link and one uploaded CSS file. Observed ${found.missing.length} missing link(s) and ${candidates.length} CSS file(s). Graph traversal supplies file information; it does not choose the patch.`,{eligible,missing:found.missing,candidates});
      if(!eligible){s.finish();finished=true;return true;}
      css=candidates[0];s.act('read',{file:css});readCSS=true;return false;
    }
    if(!edited){
      const target=stylesheets(source.content).find(l=>l.href===found.missing[0]);
      if(!target){decision('Stop without editing','The previously observed missing link is not present in the opened HTML source.',{eligible:false});s.finish();finished=true;return true;}
      const tag=target.tag.replace(/(\shref\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/i,(_,p)=>p+'"'+css+'"');
      decision('Replace the exact stylesheet reference','The local rule changes the missing href in the opened HTML to the sole uploaded CSS filename. Other source text is preserved.',{tool:'edit',file:found.entry,from:target.href,to:css});
      edited=s.act('edit',{file:found.entry,content:source.content.replace(target.tag,()=>tag)}).ok;
      if(!edited){s.finish();finished=true;return true;}return false;
    }
    if(!checked){s.act('check');checked=true;return false;}
    s.finish();finished=true;return true;
  }};
}
