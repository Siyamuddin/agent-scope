/** The UI renders snapshots from real harness events; it never invents algorithm state. */
import { createSession, snapshot, runDemo, initialTasks, DEFAULT_PROMPT, SCENARIOS, shippingCharge, createClassroomRun } from './runtime.mjs';
import { Graph, bfs, dfs, topologicalSort, stronglyConnectedComponents } from './core.mjs';

const $ = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const offlineFile = Boolean(globalThis.AGENTSCOPE_OFFLINE);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  workflow:'M5 4h5v5H5z M14 15h5v5h-5z M5 15h5v5H5z M7.5 9v6 M10 6.5h6.5V15',
  layers:'m12 3 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  chart:'M4 3v17h17 M8 16v-5 M13 16V7 M18 16V4',
  present:'M3 4h18v12H3z M12 16v5 M7 21l5-5 5 5 M7 8h10 M7 12h6',
  code:'m8 7-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
  expand:'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5',
  plug:'M8 3v5 M16 3v5 M6 8h12v3a6 6 0 0 1-12 0V8 M12 17v4',
  terminal:'M3 5h18v15H3z m4 4 3 3-3 3 M13 15h4',
  sparkles:'m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3z M20 3v4 M18 5h4',
  message:'M4 4h16v13H9l-5 4V4z M8 8h8 M8 12h5',
  play:'m8 4 12 8-12 8V4z', pause:'M8 4v16 M16 4v16', stop:'M5 5h14v14H5z',
  shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3z m-4 9 3 3 5-6',
  scan:'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5 M6 12h12',
  activity:'M2 12h5l3-8 4 16 3-8h5', reset:'M4 10a8 8 0 1 1 1 8 M4 4v6h6',
  previous:'M5 5v14 M19 5l-10 7 10 7V5z',next:'M19 5v14 M5 5l10 7-10 7V5z',
  file:'M5 3h9l5 5v13H5V3z M14 3v6h5 M9 13h6 M9 17h6',
  check:'m5 12 4 4L19 6',flask:'M9 3h6 M10 3v7L4 19c-1 1 0 2 1 2h14c1 0 2-1 1-2l-6-9V3 M8 14h8',
  list:'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
  download:'M12 3v12 m-5-5 5 5 5-5 M4 15v6h16v-6',
  info:'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
};
function icon(name) { return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.workflow}"/></svg>`; }
function fillIcons(root = document) { root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); }); }
fillIcons();

let mode = 'demo', scenario = 'success', page = 'workspace', graphKind = 'tasks';
let events = [], cursor = -1, playing = false, busy = false, playbackTimer = null, controller = null, generation = 0;
let initialState = snapshot(createSession()), selectedFile = 'src/shipping.json', userPrompt = DEFAULT_PROMPT;
let config = {liveAvailable:false,tokenRequired:true,model:''}, demoToken = '', configFailed = false;
let lastChatSignature = '', lastTimelineSignature = '', toastTimer;
const scenarioDescriptions = {success:'The complete agent journey',cycle:'A deadlock caught before any edit',failed_test:'A failing boundary test drives a repair',missing_tool:'An absent BST entry stops the action'};
const baseTests = [{name:'Subtotal $0.00',subtotal:0,expected:4.99},{name:'Subtotal $49.99',subtotal:49.99,expected:4.99},{name:'Exact $50 boundary',subtotal:50,expected:0},{name:'Subtotal $50.01',subtotal:50.01,expected:0},{name:'Subtotal $100.00',subtotal:100,expected:0}];
const conceptInfo = {
  BST:{name:'Binary search tree',complexity:'O(h)',title:'Compare. Branch. Find the tool.',text:'Tool names are indexed in our custom BST. A successful lookup authorizes dispatch to a known implementation. Height h determines the number of comparisons.'},
  BFS:{name:'Breadth-first search',complexity:'O(V + E)',title:'Find context one level at a time.',text:'BFS explores a supplied graph of related files. A circular queue holds the frontier; each reachable file is visited once. The graph comes from fixture metadata.'},
  DFS:{name:'Depth-first search',complexity:'O(V + E)',title:'A back edge reveals a cycle.',text:'The custom stack records unfinished vertices. An edge to a gray ancestor identifies a circular prerequisite; finished vertices have no unfinished descendants.'},
  SCC:{name:'Kosaraju SCC',complexity:'O(V + E)',title:'Find the exact cycle members.',text:'One DFS records finish order. A second traversal follows reversed edges. Each strongly connected component groups vertices that can reach one another.'},
  'Topological Sort':{name:'Topological sort',complexity:'O(V + E)',title:'Prerequisites define the order.',text:'Kahn’s algorithm queues vertices with zero in-degree. This computes a proposed order. The harness then separately checks that prerequisites actually complete.'},
  Queue:{name:'Ready task queue',complexity:'O(1) enqueue',title:'Ready means prerequisites completed.',text:'The harness refreshes the list of executable tasks after each completion. Queue operations take O(1); refreshing the list also scans task prerequisites.'},
};

function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => $('toast').hidden = true, 4500); }
function currentEvent() { return events[cursor] || null; }
function currentState() { return currentEvent()?.state || initialState; }
function concept(event) { return conceptInfo[event?.algorithm] || {name:event?.kind==='decision' || event?.kind==='model' ? 'Provider → harness' : 'Agent harness',complexity:event?.phase || 'Ready',title:'The model proposes. Code verifies.',text:'The model chooses structured tool calls. Our harness performs the actual operations and checks the results. A success claim alone cannot complete the task.'}; }

function setPage(next) {
  if(next!=='workspace' && playing) stopPlayback();
  page = ['stage','workspace','learn','benchmarks','guide'].includes(next) ? next : 'stage';
  document.body.classList.toggle('classroom',page==='stage');
  if(page!=='stage') stopStage(); else {document.body.classList.remove('presenting');renderStage();}
  for (const name of ['stage','workspace','learn','benchmarks','guide']) $(name+'Page').hidden = name !== page;
  all('[data-page]').forEach(el => { el.classList.toggle('active',el.dataset.page===page); if(el.dataset.page===page) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current'); });
  $('pageBreadcrumb').textContent = {stage:'Classroom',workspace:'Workspace',learn:'How it works',benchmarks:'Benchmarks',guide:'Demo guide'}[page];
  try { history.replaceState(null,'','#'+page); } catch { /* Some local preview frames restrict history. */ }
  window.scrollTo({top:0,behavior:'instant'});
}
all('[data-page]').forEach(el => el.addEventListener('click', () => setPage(el.dataset.page)));
document.querySelector('.brand').addEventListener('click',e=>{e.preventDefault();setPage('stage');});
all('[data-inspect]').forEach(el => el.addEventListener('click',()=>{setPage('workspace');graphKind=el.dataset.inspect;$('autoFollow').checked=false;renderGraph();}));
$('learnMore').addEventListener('click',()=>setPage('learn'));
$('presenter').addEventListener('click',()=>{const presenting=document.body.classList.toggle('presenting');$('presenter').innerHTML=icon('expand')+(presenting?'Exit presenter':'Presenter mode');$('presenter').setAttribute('aria-pressed',String(presenting));});

function stopPlayback() { playing=false;clearTimeout(playbackTimer);playbackTimer=null;renderControls(); }
function scheduleTick() {
  clearTimeout(playbackTimer);
  if(!playing) return;
  playbackTimer=setTimeout(()=>{
    if(cursor<events.length-1) setCursor(cursor+1);
    else if(!busy) return stopPlayback();
    scheduleTick();
  },page==='stage'&&mode==='live'?85:Number($('speed').value));
}
function startPlayback() { if(!events.length) return startRun(); playing=true;renderControls();scheduleTick(); }
function resetRun() {
  generation++; controller?.abort();controller=null;busy=false;stopPlayback();
  events=[];cursor=-1;selectedFile='src/shipping.json';
  initialState=snapshot(createSession({provider:mode==='live'?'openai':'offline',scenario}));
  graphKind='tasks';lastChatSignature='';lastTimelineSignature='';render();
}
function chooseScenario(id) {
  if(mode==='live'&&id!=='success') return toast('Controlled edge cases use the scripted provider. Switch to Scripted demo to run them.');
  scenario=id;resetRun();$('scenarioDescription').textContent=scenarioDescriptions[id];
  all('[data-scenario]').forEach(el=>el.classList.toggle('active',el.dataset.scenario===id));
}
all('[data-scenario]').forEach(el=>el.addEventListener('click',()=>chooseScenario(el.dataset.scenario)));
function setMode(next) {
  if(next===mode) return;
  mode=next;scenario='success';resetRun();
  $('demoMode').classList.toggle('active',mode==='demo');$('liveMode').classList.toggle('active',mode==='live');
  $('providerBadge').textContent=mode==='demo'?'SCRIPTED PROVIDER':'LIVE OPENAI';
  $('promptInput').readOnly=mode==='demo';
  $('promptModeNote').innerHTML='<i class="dot mint"></i>'+(mode==='demo'?'Prepared classroom scenario':'Sent to your server');
  all('[data-scenario]').forEach(el=>{el.disabled=mode==='live'&&el.dataset.scenario!=='success';el.classList.toggle('active',el.dataset.scenario==='success');});
  $('scenarioDescription').textContent=mode==='demo'?scenarioDescriptions.success:'Model chooses the tool calls';
  render();
}
$('demoMode').addEventListener('click',()=>setMode('demo'));
$('liveMode').addEventListener('click',()=>{if(config.liveAvailable&&demoToken)setMode('live');else openConnection();});
$('promptInput').value=DEFAULT_PROMPT;$('promptInput').readOnly=true;
$('promptForm').addEventListener('submit',e=>{e.preventDefault();if(busy){cancelLive();return;}startRun();});
function cancelLive(){ controller?.abort();busy=false;stopPlayback();toast('Live request cancelled. The received trace is still available.');renderControls(); }
async function startRun(view='workspace') {
  if(mode==='live'&&(!config.liveAvailable||!demoToken))return openConnection();
  userPrompt=mode==='demo'||view==='stage'?DEFAULT_PROMPT:$('promptInput').value.trim();
  if(!userPrompt)return toast('Enter a task before starting the agent.');
  resetRun();setPage(view);
  if(mode==='demo') {
    const result=runDemo(scenario);events=result.events;setCursor(0);playing=true;renderControls();scheduleTick();return;
  }
  const myGeneration=generation;busy=true;controller=new AbortController();playing=true;renderControls();scheduleTick();
  try {
    const response=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json','x-demo-token':demoToken},body:JSON.stringify({prompt:userPrompt,scenario:'success'}),signal:controller.signal});
    if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.error||`Server returned HTTP ${response.status}.`);}
    if(!response.body)throw new Error('This browser cannot read a streamed response.');
    const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
    function accept(line){if(!line.trim())return;let event;try{event=JSON.parse(line);}catch{throw new Error('The server returned an invalid event.');}if(!event.state)event.state=events.at(-1)?.state||initialState;events.push(event);if(cursor<0)setCursor(0);else renderControls();if(page==='stage')renderStage();}
    while(true){const {done,value}=await reader.read();if(myGeneration!==generation)return;pending+=decoder.decode(value||new Uint8Array(),{stream:!done});const lines=pending.split('\n');pending=lines.pop();for(const line of lines)accept(line);if(done){accept(pending);break;}}
    if(!events.some(e=>e.kind==='complete'))throw new Error('The connection ended before a completion event. No verified success is claimed.');
  } catch(error) {
    if(myGeneration!==generation)return;
    const detail=error.name==='AbortError'?'The presenter cancelled this live request. No further provider calls will be made by this request.':error.message;
    events.push({id:events.length,kind:'error',phase:'complete',algorithm:'',title:error.name==='AbortError'?'Run cancelled':'Live request failed',detail,data:{},state:events.at(-1)?.state||initialState});
    if(cursor<0)setCursor(0);toast(detail);
  } finally {if(myGeneration===generation){busy=false;controller=null;renderControls();if(playing)scheduleTick();else render();}}
}
function setCursor(next) {
  cursor=Math.max(-1,Math.min(events.length-1,next));
  const event=currentEvent();
  if($('autoFollow').checked && event?.graph?.kind) graphKind=event.graph.kind;
  if(event?.kind==='patch')selectedFile=event.data.path;
  render();
}
$('playPause').addEventListener('click',()=>{if(playing)stopPlayback();else if(cursor===events.length-1&&!busy&&events.length){setCursor(0);startPlayback();}else startPlayback();});
$('previous').addEventListener('click',()=>{stopPlayback();setCursor(cursor-1);});
$('next').addEventListener('click',()=>{stopPlayback();if(!events.length){events=runDemo(scenario).events;setCursor(0);}else setCursor(cursor+1);});
$('nextAction').addEventListener('click',()=>{
  stopPlayback();if(!events.length){if(mode==='live')return toast('Run the live agent first.');events=runDemo(scenario).events;setCursor(0);return;}
  const current=currentEvent();let target=cursor+1;
  if(current?.kind==='algorithm')while(target<events.length && events[target].kind==='algorithm' && events[target].algorithm===current.algorithm)target++;
  setCursor(Math.min(target,events.length-1));
});
$('reset').addEventListener('click',resetRun);
$('timeline').addEventListener('input',e=>{stopPlayback();setCursor(Number(e.target.value));});
$('speed').addEventListener('change',()=>{if(playing)scheduleTick();});
all('[data-graph]').forEach(el=>el.addEventListener('click',()=>{graphKind=el.dataset.graph;$('autoFollow').checked=false;renderGraph();}));
$('autoFollow').addEventListener('change',()=>{if($('autoFollow').checked&&currentEvent()?.graph){graphKind=currentEvent().graph.kind;renderGraph();}});
$('startGuided').addEventListener('click',()=>{setMode('demo');chooseScenario('success');startRun();});

function renderControls() {
  const count=events.length;
  $('playPause').innerHTML=icon(playing?'pause':'play')+(playing?'Pause':cursor===count-1&&count&&!busy?'Replay':'Play');
  $('runButton').innerHTML=icon(busy?'stop':'play')+(busy?'Cancel run':'Run agent');
  $('previous').disabled=cursor<0;$('next').disabled=busy&&cursor>=count-1 || mode==='live'&&!count;
  $('nextAction').disabled=mode==='live'&&!count || count>0&&cursor>=count-1;
  $('timeline').max=Math.max(0,count-1);$('timeline').value=Math.max(0,cursor);$('timeline').disabled=count<2;
  $('stepCounter').textContent=`${Math.max(0,cursor+1)} / ${count}`;
  $('downloadTrace').disabled=!count;
  $('playPause').disabled=mode==='live'&&!count&&!busy;
  if(busy && !count)$('playPause').innerHTML=icon('activity')+'Waiting';
}

function graphModel() {
  const event=currentEvent(),state=currentState();
  if(event?.graph?.kind===graphKind)return event.graph;
  if(graphKind==='tools'){
    const tree=state.toolTree;return{kind:'tools',nodes:tree.nodes.map(n=>({...n,label:n.key})),edges:tree.nodes.flatMap(n=>[n.left>=0?[n.id,n.left]:null,n.right>=0?[n.id,n.right]:null].filter(Boolean))};
  }
  if(graphKind==='files')return{kind:'files',...state.workspaceGraph};
  const tasks=state.tasks.length?state.tasks:initialTasks(scenario==='cycle');
  const edges=state.tasks.length?state.edges:tasks.flatMap(t=>t.dependsOn.map(d=>[d,t.id]));
  return{kind:'tasks',nodes:tasks.map(t=>({id:t.id,label:t.title,tool:t.tool})),edges,preview:!state.tasks.length};
}
function layoutGraph(graph,state) {
  if(graph.kind==='tasks')return graph.nodes.map((n,i)=>({...n,x:65+i*305,y:150,w:205,h:99}));
  if(graph.kind==='files')return graph.nodes.map((n,i)=>({...n,...[{x:60,y:156},{x:570,y:30},{x:630,y:159},{x:570,y:288}][i],w:230,h:80}));
  const out=[];
  function place(id,x,y,spread){const n=graph.nodes.find(v=>v.id===id);if(!n)return;out.push({...n,x:x-105,y,w:210,h:80});if(n.left>=0)place(n.left,x-spread,y+130,spread/2);if(n.right>=0)place(n.right,x+spread,y+130,spread/2);}
  place(state.toolTree.root,470,18,245);return out;
}
function nodeStatus(node,event,state,graph) {
  const matching=event?.graph?.kind===graph.kind, d=matching?event.data||{}:{};
  if(graph.kind==='tasks' && !graph.preview){
    const task=state.tasks.find(t=>t.id===node.id);
    if(task?.status==='blocked'||task?.status==='failed')return'blocked';
    if(matching&&d.type==='back-edge'&&(d.edge||[]).includes(node.id))return'blocked';
    if((d.cyclicComponents||[]).some(c=>c.includes(node.id)))return'blocked';
    if(d.node===node.id || (d.active||[]).includes(node.id) || task?.status==='running')return'active';
    if(task?.status==='completed')return'done';
    if(task?.status==='ready')return'ready';
    if((d.queue||[]).includes(node.id))return'ready';
    // Algorithm-visited is explicitly labelled separately from completed tasks.
    if((d.visited||[]).includes(node.id))return'done';
  }else{
    if(d.node===node.id || (d.active||[]).includes(node.id))return'active';
    if((d.queue||[]).includes(node.id))return'ready';
    if((d.visited||[]).includes(node.id))return'done';
  }
  return'pending';
}
function shortLines(label,max) {
  if(label.length<=max)return[label];
  const cut=label.lastIndexOf(' ',max);if(cut>5)return[label.slice(0,cut),label.slice(cut+1)];
  const slash=label.lastIndexOf('/',max);if(slash>0)return[label.slice(0,slash+1),label.slice(slash+1)];
  return[label.slice(0,max),label.slice(max)];
}
function renderGraph() {
  const event=currentEvent(),state=currentState(),graph=graphModel(),nodes=layoutGraph(graph,state);
  const matching=event?.graph?.kind===graphKind,d=matching?event.data||{}:{};
  all('[data-graph]').forEach(el=>{el.classList.toggle('active',el.dataset.graph===graphKind);el.setAttribute('aria-selected',String(el.dataset.graph===graphKind));});
  const transpose=event?.algorithm==='SCC'&&d.phase==='transpose';
  $('graphLabel').textContent=graphKind==='tasks'?(transpose?'TRANSPOSE GRAPH · REVERSED EDGES':'TASK PREREQUISITES'):graphKind==='tools'?'BINARY SEARCH TREE · TOOL REGISTRY':'RELATED FILES · BFS DISCOVERY';
  let status=graph.preview?'Plan preview · not executed':cursor<0?'Ready to explore':state.status==='blocked'?'Workflow blocked':state.status==='complete'?'Verified completion':busy?'Receiving live events':playing?'Execution playback':'Paused at this state';
  $('graphStatus').innerHTML='<i class="dot"></i>'+esc(status);
  $('graph').setAttribute('aria-label',`${$('graphLabel').textContent}. ${status}. ${event?.detail||''}`);
  const colors=[['edge','#48616d'],['active','#f7b696'],['cycle','#ef96a7']];
  let svg='<defs>'+colors.map(([name,color])=>`<marker id="arrow-${name}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 9 5 L 0 9 z" fill="${color}"/></marker>`).join('')+'</defs>';
  for(const [u,v] of graph.edges){
    const a=nodes.find(n=>n.id===u),b=nodes.find(n=>n.id===v);if(!a||!b)continue;
    const active=d.edge?.[0]===u&&d.edge?.[1]===v;
    const cycle=graphKind==='tasks'&&(state.status==='blocked'||d.type==='back-edge'&&active);
    const cls=cycle?'cycle':active?'active':'edge';let path;
    if(graphKind==='tools')path=`M${a.x+a.w/2},${a.y+a.h} C${a.x+a.w/2},${a.y+a.h+25} ${b.x+b.w/2},${b.y-25} ${b.x+b.w/2},${b.y-7}`;
    else if(graphKind==='tasks'&&a.x>=b.x)path=`M${a.x+a.w/2},${a.y+a.h+2} C${a.x+a.w/2},375 ${b.x+b.w/2},375 ${b.x+b.w/2},${b.y+b.h+7}`;
    else path=`M${a.x+a.w+3},${a.y+a.h/2} C${a.x+a.w+65},${a.y+a.h/2} ${b.x-65},${b.y+b.h/2} ${b.x-7},${b.y+b.h/2}`;
    svg+=`<path class="graph-edge ${cls==='edge'?'':cls}" d="${path}" marker-end="url(#arrow-${cls})"/>`;
    if(graphKind==='tools'){const label=u===state.toolTree.root?(b.x<a.x?'less than':'greater than'):'';if(label)svg+=`<text class="graph-edge-label" text-anchor="middle" x="${(a.x+b.x)/2+a.w/2}" y="${a.y+a.h+36}">${esc(label)}</text>`;}
  }
  if(graph.preview)svg+='<text class="graph-note" x="470" y="75" text-anchor="middle">ILLUSTRATIVE PLAN · WAITING FOR THE AGENT</text>';
  for(const n of nodes){
    const status=nodeStatus(n,event,state,graph), lines=shortLines(n.label,graphKind==='tasks'?22:25);
    let sub=graphKind==='tools'?'registered tool':graphKind==='files'?(state.files[n.id]?.readOnly?'read only':'editable rule'):graph.preview?'pending proposal':state.tasks[n.id]?.status||'pending';
    if(graphKind==='tasks'&&d.indegree)sub=`in-degree ${d.indegree[n.id]} · ${d.order?.includes(n.id)?'ordered':'not ordered'}`;
    else if(graphKind==='tasks'&&d.discovery)sub=`discover ${d.discovery[n.id]||'—'} · finish ${d.finish?.[n.id]||'—'}`;
    else if(graphKind==='files'&&d.distances)sub=`distance ${d.distances[n.id]??'∞'}`;
    else if(graphKind==='tools'&&d.path?.includes(n.id))sub=`comparison ${d.path.indexOf(n.id)+1}${d.type==='found'&&d.node===n.id?' · found':''}`;
    const y=lines.length>1?n.y+34:n.y+36;
    svg+=`<g class="graph-node ${status}"><title>${esc(n.label)} — ${esc(sub)}</title><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10"/><circle class="node-light" cx="${n.x+15}" cy="${n.y+15}" r="3"/><text class="node-number" text-anchor="end" x="${n.x+n.w-14}" y="${n.y+19}">${n.id}</text>`;
    for(let i=0;i<lines.length;i++)svg+=`<text text-anchor="middle" x="${n.x+n.w/2}" y="${y+i*18}">${esc(lines[i])}</text>`;
    svg+=`<text class="node-sub" text-anchor="middle" x="${n.x+n.w/2}" y="${n.y+n.h-13}">${esc(sub)}</text></g>`;
  }
  let note='';
  if(d.components?.length)note='SCC groups: '+d.components.map(c=>`{ ${c.join(', ')} }`).join('   ');
  else if(d.order?.length)note=(graphKind==='tasks'&&d.indegree?'PROPOSED ORDER':'VISIT ORDER')+'  '+d.order.join(' → ');
  else if(graphKind==='files')note='Links are supplied fixture metadata, not parsed imports.';
  else if(graphKind==='tools')note='Lexicographic comparisons · handwritten BST';
  if(note)svg+=`<text class="graph-note" x="470" y="398" text-anchor="middle">${esc(note)}</text>`;
  $('graph').innerHTML=svg;
  const legend=document.querySelector('.graph-legend');
  legend.innerHTML=(event?.kind==='algorithm'&&matching?'<span><i class="dot mint"></i>Visited / ordered</span>':'<span><i class="dot mint"></i>Complete</span>')+'<span><i class="dot peach"></i>Active</span><span><i class="dot blue"></i>Queued / ready</span><span><i class="dot muted"></i>Pending</span><span><i class="dot pink"></i>Blocked / cycle</span>';
}

function renderOperation() {
  const event=currentEvent(),info=concept(event);
  $('operationAlgorithm').textContent=info.name;$('operationComplexity').textContent=info.complexity;
  $('operationTitle').textContent=event?.title||'One request. A visible chain of actions.';
  $('operationDetail').textContent=event?.detail||'Start a run to watch real data structures drive a miniature agent workflow.';
  $('stepBadge').textContent=String(cursor+1).padStart(2,'0');
  $('whyTitle').textContent=info.title;$('whyText').textContent=info.text;
  $('operationIcon').innerHTML=icon(event?.kind==='test'?'flask':event?.kind==='patch'?'file':event?.kind==='complete'?'check':'workflow');
}
function nodeLabel(id,event) { const n=event?.graph?.nodes.find(n=>n.id===id);return n?.label||`Task ${id}`; }
function renderInspector() {
  const e=currentEvent(),s=currentState(),d=e?.data||{};
  const isAlgorithmQueue=e?.kind==='algorithm'&&Array.isArray(d.queue),q=isAlgorithmQueue?d.queue:s.queue;
  const queueTitle=$('queueView').previousElementSibling.querySelector('span');
  queueTitle.textContent=isAlgorithmQueue?(e.algorithm==='BFS'?'BFS FRONTIER':e.algorithm==='Topological Sort'?'TOPO FRONTIER':'READY QUEUE'):'READY TASKS';
  $('queueCount').textContent=q.length;
  $('queueView').innerHTML=q.length?q.map(id=>`<span class="queue-chip" title="${esc(nodeLabel(id,e))}">${id}</span>`).join(''):'<span class="empty-state">Queue is empty</span>';
  const stack=d.stack||[];
  $('stackView').previousElementSibling.querySelector('span').textContent='DFS STACK';
  $('stackCount').textContent=stack.length;
  $('stackView').innerHTML=stack.length?stack.map((item,i)=>{const id=typeof item==='object'?(item.vertex??item.node??item.v):item;return`<div class="stack-frame" title="${esc(nodeLabel(id,e))}"><span>vertex ${esc(id)}</span><span>${i===stack.length-1?'← top':'frame '+i}</span></div>`;}).join(''):'<div class="stack-empty">Stack is empty</div>';
  $('toolCount').textContent=s.toolCalls;$('modelCount').textContent=s.modelCalls;
  $('taskCount').textContent=`${s.tasks.filter(t=>t.status==='completed').length}/${s.tasks.length}`;
  $('testsCount').textContent=s.tests.length?`${s.tests.filter(t=>t.passed).length}/${s.tests.length}`:'—';
}

function isChatEvent(e) { return ['decision','model','model_call','tool_call','plan','patch','verification','blocked','error','complete','message','model_message'].includes(e.kind); }
function renderChat() {
  const visible=events.slice(0,cursor+1).filter(isChatEvent),sig=visible.map(e=>e.id+':'+e.kind).join(',')+mode+scenario+(cursor>=0);
  if(sig===lastChatSignature)return;lastChatSignature=sig;
  if(cursor<0){$('chatLog').innerHTML=`<div class="chat-welcome"><div class="welcome-emblem">${icon('workflow')}</div><h3>A small task.<br>A whole agent journey.</h3><p>Watch the ${mode==='demo'?'scripted provider':'OpenAI model'} propose actions. Inspect the algorithms that make those actions work.</p><div class="welcome-item"><span>01</span> Discover &amp; plan</div><div class="welcome-item"><span>02</span> Validate &amp; execute</div><div class="welcome-item"><span>03</span> Test &amp; verify</div></div>`;return;}
  let html=`<article class="chat-entry user"><div class="chat-who"><span class="chat-avatar">${icon('message')}</span>YOUR TASK</div><p>${esc(userPrompt)}</p></article>`;
  for(const e of visible){
    const model=['decision','model','model_call','message','model_message'].includes(e.kind),error=e.kind==='blocked'||e.kind==='error'||e.kind==='verification'&&!e.data.passed,success=e.kind==='complete'&&e.data.verified;
    let detail='';
    if(e.kind==='tool_call'){const args=JSON.stringify(e.data.arguments);detail=`<div class="chat-code">${esc(e.data.name)}(${esc(args)})</div>`;}
    else if(e.kind==='decision'&&e.data.tool)detail=`<div class="chat-code">→ ${esc(e.data.tool)}</div>`;
    else if(e.kind==='patch')detail=`<div class="chat-code">src/shipping.json · revision ${e.state.revision}</div>`;
    else if(['complete','verification','blocked','error','message','model_message'].includes(e.kind))detail=`<p class="entry-detail">${esc(e.detail)}</p>`;
    html+=`<article class="chat-entry ${error?'error':success?'success':''}"><div class="chat-who"><span class="chat-avatar">${icon(model?'sparkles':success?'check':error?'info':'terminal')}</span>${model?(mode==='demo'?'SCRIPTED PROVIDER':'OPENAI MODEL'):'HARNESS'}<span class="chat-id">${String(e.id+1).padStart(2,'0')}</span></div><strong>${esc(e.title)}</strong>${detail}</article>`;
  }
  if(busy&&!visible.length)html+='<p class="entry-detail">Waiting for the model’s first tool request…</p>';
  $('chatLog').innerHTML=html;$('chatLog').scrollTop=$('chatLog').scrollHeight;
}
function renderFiles() {
  const s=currentState(),file=s.files.find(f=>f.path===selectedFile)||s.files[1];
  $('fileTabs').innerHTML=s.files.map(f=>`<button class="file-tab ${f.path===file.path?'active':''}" data-file="${esc(f.path)}">${esc(f.path.split('/').at(-1))}</button>`).join('');
  $('fileName').textContent=file.path;$('revisionLabel').textContent='REVISION '+s.revision;
  $('fileState').textContent=file.readOnly?'Read only · fixture':s.revision?'Edited in memory':'Original rule';
  const initial=initialState.files.find(f=>f.path===file.path)?.content.split('\n')||[];
  const lines=file.content.trimEnd().split('\n');
  $('fileContent').innerHTML=lines.map((line,i)=>`<span class="code-line ${line!==initial[i]?'modified':''}"><span class="line-number">${i+1}</span>${esc(line)}</span>`).join('');
  if(file.path==='src/shipping.json'){
    const rule=JSON.parse(file.content);$('changeSummary').textContent=s.revision?`Revision ${s.revision}: free shipping for subtotal ${rule.inclusive?'≥':'>'} $${rule.freeThreshold.toFixed(2)}; fee below threshold $${rule.baseFee.toFixed(2)}.`:'The initial rule uses > $50. An order of exactly $50 still pays $4.99.';
  } else $('changeSummary').textContent=file.readOnly?'This fixture is shown for context. Only the shipping rule is editable.':'Current contents in the isolated workspace.';
}
$('fileTabs').addEventListener('click',e=>{const button=e.target.closest('[data-file]');if(button){selectedFile=button.dataset.file;renderFiles();}});
function renderTests() {
  const e=currentEvent(),s=currentState(),inProgress=e?.kind==='test',current=s.testRevision===s.revision;
  const passed=s.tests.filter(t=>t.passed).length,failed=s.tests.some(t=>!t.passed),stale=s.tests.length&&!current&&!inProgress;
  $('testResults').innerHTML='<div class="test-row test-heading"><span></span><span>TEST CASE</span><span>EXPECT</span><span>ACTUAL</span></div>'+baseTests.map(base=>{
    const test=s.tests.find(t=>t.subtotal===base.subtotal);return`<div class="test-row ${test?(test.passed?'pass':'fail'):''}"><span class="test-icon">${test?(test.passed?'✓':'×'):'○'}</span><span class="test-name">${esc(base.name)}${base.subtotal===50?'<small>EDGE</small>':''}</span><span class="test-value">$${base.expected.toFixed(2)}</span><span class="test-value">${test?'$'+test.actual.toFixed(2):'—'}</span></div>`;
  }).join('');
  const badge=$('verificationBadge');badge.className='tiny-tag';
  badge.textContent=!s.tests.length?'AWAITING TESTS':stale?'PREVIOUS REVISION':inProgress?'RUNNING TESTS':failed?'REPAIR REQUIRED':`${passed}/5 PASSED`;
  if(s.tests.length&&!stale&&!inProgress)badge.classList.add(failed?'error':'success');
  const summary=$('verificationSummary');summary.className='verification-bottom';
  let text='Tests will execute against the edited checkout rule.';
  if(stale)text='These results are from an earlier revision. The new edit must be tested.';
  else if(inProgress)text=`Computing test ${s.tests.length} of 5 against revision ${s.revision}.`;
  else if(s.tests.length){text=failed?'A real assertion failed. The agent must repair the rule.':`All 5 cases verified against revision ${s.testRevision}.`;summary.classList.add(failed?'error':'success');}
  summary.innerHTML=icon(failed?'info':passed===5&&current?'check':'flask')+esc(text);
}
function timelineEvents() {
  return events.filter((e,i)=>['decision','plan','patch','verification','blocked','error','complete','model_call'].includes(e.kind)||(e.kind==='algorithm'&&events[i-1]?.algorithm!==e.algorithm));
}
function renderTimeline() {
  const meaningful=timelineEvents(),sig=meaningful.map(e=>e.id).join(',')+':'+cursor;
  if(sig===lastTimelineSignature)return;lastTimelineSignature=sig;
  if(!events.length){$('eventTimeline').innerHTML=`<div class="trace-empty">${icon('activity')}Every visible step will be linked to a real event from the execution trace.</div>`;return;}
  let activeId=-1;for(const e of meaningful)if(e.id<=cursor)activeId=e.id;
  $('eventTimeline').innerHTML=meaningful.map(e=>`<button class="event-pill ${e.id===activeId?'active':''} ${e.id>cursor?'future':''} ${e.kind==='error'||e.kind==='blocked'?'error':''}" data-event="${e.id}" aria-label="Step ${e.id+1}: ${esc(e.title)}"><span class="event-n">${String(e.id+1).padStart(2,'0')}</span><span class="event-name">${esc(e.kind==='algorithm'?concept(e).name:e.title)}</span><span class="event-type">${esc(e.phase)}</span></button>`).join('');
  const active=$('eventTimeline').querySelector('.active');if(active){const left=active.offsetLeft-$('eventTimeline').offsetLeft;$('eventTimeline').scrollLeft=Math.max(0,left-$('eventTimeline').clientWidth/2+70);}
}
$('eventTimeline').addEventListener('click',e=>{const el=e.target.closest('[data-event]');if(el){stopPlayback();setCursor(events.findIndex(event=>event.id===Number(el.dataset.event)));}});
$('downloadTrace').addEventListener('click',()=>{
  const data={project:'AgentScope',provider:mode==='live'?'OpenAI live':'scripted decisions / real tools',scenario,exportedAt:new Date().toISOString(),note:'Observable application events; not private model reasoning.',events};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`agentscope-${scenario}-trace.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
function render(){if(page==='stage')renderStage();renderControls();renderGraph();renderOperation();renderInspector();renderChat();renderFiles();renderTests();renderTimeline();}

async function loadConfig() {
  if(offlineFile){
    config={liveAvailable:false,tokenRequired:true,model:''};
    $('connectionStatus').innerHTML='<i class="dot mint"></i>Offline demonstration';
    $('liveStatusText').textContent='This standalone file runs the real scripted demonstration entirely offline. Live OpenAI mode needs the full project running on Vercel or the local Node server; API keys cannot be entered into this file.';
    $('saveConnection').disabled=true;return;
  }
  try {const response=await fetch('/api/config',{cache:'no-store'});if(!response.ok)throw new Error();config=await response.json();configFailed=false;}
  catch {configFailed=true;config={liveAvailable:false,tokenRequired:true,model:''};}
  $('connectionStatus').innerHTML='<i class="dot mint"></i>'+(config.liveAvailable?'Live server configured':'Scripted demo ready');
  $('liveStatusText').textContent=config.liveAvailable?`The server is configured for ${config.model}. Enter the presenter passphrase to use paid model requests.`:configFailed?'The live server could not be reached. Scripted mode works in this browser. Start the local server or deploy the complete project to enable the API.':'The live server is waiting for its credentials. The scripted demonstration already works without an API key.';
  $('saveConnection').disabled=!config.liveAvailable;
}
function openConnection(){$('demoToken').value=demoToken;$('connectionDialog').showModal();loadConfig();}
$('connectionButton').addEventListener('click',openConnection);
$('refreshConfig').addEventListener('click',async()=>{await loadConfig();toast(config.liveAvailable?'Server configuration found.':'The live server is not configured yet.');});
$('saveConnection').addEventListener('click',()=>{
  const value=$('demoToken').value.trim();
  if(!value)return toast('Enter the separate demo passphrase you set on the server.');
  if(value.startsWith('sk-')){ $('demoToken').value='';return toast('That looks like an API key. Put it in the server environment, never in this form.'); }
  demoToken=value;$('demoToken').value='';$('connectionDialog').close();setMode('live');toast('Live mode selected. Your next run will call the configured model.');
});
$('connectionDialog').addEventListener('close',()=>{$('demoToken').value='';});

let benchmarkData;
const formatMs=n=>n<.001?n.toFixed(6):n.toFixed(3);
function renderBenchmarks(report) {
  benchmarkData=report;
  const rows=report.graphRows, maxChecks=Math.max(...rows.map(r=>r.bfs.checks)),maxTime=Math.max(...rows.map(r=>r.bfs.meanMs),.000001);
  const bars=(key,max,suffix)=>rows.map(r=>`<div class="bar-row"><span class="bar-label">${r.vertices.toLocaleString()}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(.6,r.bfs[key]/max*100)}%"></div></div><span class="bar-value">${key==='checks'?r.bfs[key].toLocaleString():formatMs(r.bfs[key])} ${suffix}</span></div>`).join('');
  $('benchmarkContent').innerHTML=`<div class="bench-chart"><div><div class="chart-title">BFS · edge inspections vs. vertices</div>${bars('checks',maxChecks,'edges')}<p class="chart-caption">Exact operations help interpret noisy timings.</p></div><div><div class="chart-title">BFS · mean execution time</div>${bars('meanMs',maxTime,'ms')}<p class="chart-caption">Trace snapshots, model latency and UI excluded.</p></div></div><div class="bench-table-wrapper"><table><thead><tr><th>Vertices</th><th>Edges</th><th>BFS · ms</th><th>DFS · ms</th><th>Topo · ms</th><th>SCC · ms</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r.vertices.toLocaleString()}</td><td>${r.edges.toLocaleString()}</td><td>${formatMs(r.bfs.meanMs)}</td><td>${formatMs(r.dfs.meanMs)}</td><td>${formatMs(r.topologicalSort.meanMs)}</td><td>${formatMs(r.scc.meanMs)}</td></tr>`).join('')}</tbody></table></div>`;
  $('bstBenchmarkContent').innerHTML=`<div class="bst-comparison">${report.bstRows.map(r=>`<div class="bst-pair"><div class="bst-n">${r.nodes.toLocaleString()} tool names</div><div class="bst-values"><div><strong>${r.balanced.comparisons}</strong><span>Balanced insertion</span></div><div><strong>${r.ascending.comparisons.toLocaleString()}</strong><span>Ascending insertion</span></div></div></div>`).join('')}</div><p class="bst-note">Actual comparisons for the greatest key. This BST does not self-balance. BST measurements remain the supplied Node run when you rerun graph timings in the browser.</p>`;
  const env=report.environment;
  $('benchmarkMethod').innerHTML=`<strong>Measurement method</strong><br>${esc(env.runtime)} · ${esc(env.platform||'browser')} · ${esc(report.generatedAt.slice(0,19).replace('T',' '))} UTC<br>${report.method.warmups} warm-ups and ${report.method.repetitions} repetitions per graph size; arithmetic mean. Sparse DAG with links to the next 1st, 7th and 31st vertex. Graph construction and trace generation excluded.<br>${esc(report.method.caveat)}<br><strong>Interpretation:</strong> O(V + E) describes the algorithm core. The animation and full agent workflow add other costs.`;
}
async function loadBenchmarks(){try{if(offlineFile&&globalThis.AGENTSCOPE_OFFLINE_BENCHMARKS){renderBenchmarks(globalThis.AGENTSCOPE_OFFLINE_BENCHMARKS);return;}const response=await fetch('/benchmarks.json');if(!response.ok)throw new Error();renderBenchmarks(await response.json());}catch{$('benchmarkContent').innerHTML='<p class="method-note">Saved benchmark data could not be loaded. Run npm run benchmark to regenerate it.</p>';}}
$('browserBenchmark').addEventListener('click',async()=>{
  const button=$('browserBenchmark');button.disabled=true;button.textContent='Measuring…';
  try {
    if(!benchmarkData)await loadBenchmarks();if(!benchmarkData)throw new Error('Load the saved benchmark data first.');
    const rows=[];
    for(const n of [100,500,1000,5000]){
      await new Promise(r=>setTimeout(r,0));const edges=[];for(let u=0;u<n;u++)for(const delta of [1,7,31])if(u+delta<n)edges.push([u,u+delta]);
      const graph=new Graph(n,edges),row={vertices:n,edges:edges.length};
      for(const [name,fn] of [['bfs',()=>bfs(graph,0,false)],['dfs',()=>dfs(graph,false)],['topologicalSort',()=>topologicalSort(graph,false)],['scc',()=>stronglyConnectedComponents(graph,false)]]){
        for(let i=0;i<8;i++)fn();let total=0,result;for(let i=0;i<30;i++){const start=performance.now();result=fn();total+=performance.now()-start;}
        if(name==='scc'?result.components.length!==n:result.order.length!==n)throw new Error('Benchmark traversal validation failed.');
        row[name]={meanMs:total/30,checks:result.checks};
      }rows.push(row);
    }
    renderBenchmarks({...benchmarkData,generatedAt:new Date().toISOString(),environment:{runtime:'This browser',platform:navigator.platform},graphRows:rows});toast('Graph benchmarks completed in this browser. BST results remain the measured Node sample.');
  }catch(error){toast(error.message);}finally{button.disabled=false;button.innerHTML=icon('play')+'Run in this browser';}
});
window.addEventListener('keydown',e=>{
  if(['INPUT','TEXTAREA','SELECT','BUTTON'].includes(document.activeElement?.tagName)||$('connectionDialog').open||page!=='workspace')return;
  if(e.code==='Space'){e.preventDefault();$('playPause').click();}
  if(e.code==='ArrowRight'){e.preventDefault();$('next').click();}
  if(e.code==='ArrowLeft'){e.preventDefault();$('previous').click();}
});
let stageRun, stageTimer, autoplay=false, subtotal=50;
const money=n=>'$'+n.toFixed(2);
function stopStage(){clearTimeout(stageTimer);autoplay=false;}
function resetStage(){stopStage();stageRun=null;resetRun();}
function stageTick(){
  if(!stageRun){
    resetRun();
    const preset=$('stageScenario').value;
    stageRun=createClassroomRun({circular:preset==='cycle',repair:preset==='repair'});
    events=stageRun.session.events;
  }
  events=stageRun.session.events;
  const step=stageRun.step();if(step.done)stopStage();
  setCursor(events.length-1);
  if(autoplay)stageTimer=setTimeout(stageTick,step.tool==='run_tests'?2100:1500);
}
function renderStage(){
  const es=mode==='live'?events.slice(0,cursor+1):(stageRun?.session.events||[]);
  const last=es.at(-1), state=last?.state||initialState;
  const get=kind=>es.findLast(e=>e.kind===kind);
  const plan=get('plan'),patch=get('patch'),verification=get('verification'),blocked=get('blocked'),read=get('file');
  const discovery=es.findLast(e=>e.kind==='tool_result'&&e.data.name==='inspect_workspace');
  const error=es.findLast(e=>e.kind==='error'&&e.phase==='complete');
  const done=last?.kind==='complete';
  const rule=JSON.parse(state.files.find(f=>f.path==='src/shipping.json').content);
  const fee=shippingCharge(rule,subtotal), required=subtotal>=50?0:4.99;
  $('stageShipping').textContent=fee?money(fee):'FREE';
  $('stageReceipt').dataset.tone=$('stageOutcome').dataset.tone=fee===required?'good':'bad';
  $('stageOutcome').textContent=fee===required?'✓ Matches store policy':'× Should be '+(required?money(required):'free');
  const expr=r=>'subtotal '+(r.inclusive?'≥':'>')+' '+money(r.freeThreshold);
  $('stageRule').textContent=expr(rule);
  $('stageRevision').textContent=state.revision?'RULE REVISION '+state.revision:'ORIGINAL RULE';
  all('[data-subtotal]').forEach(b=>{const active=Number(b.dataset.subtotal)===subtotal;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));});
  const stage=verification?3:patch?2:plan?1:discovery?0:-1;
  [...$('stagePipeline').children].forEach((li,i)=>{
    li.dataset.state=done&&last.data.verified||i<stage?'done':i===stage?(blocked?'blocked':'current'):'pending';
    if(i===stage&&!done)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');
  });
  let copy=['WAITING TO START','Find out why $50 still costs $4.99','Run the agent and watch what changes in the checkout.'], evidence='';
  const pills=(values,css='stage-pills')=>'<div class="'+css+'">'+values.map(x=>'<span>'+esc(x)+'</span>').join('<b aria-hidden="true">→</b>')+'</div>';
  if(mode==='live'&&busy)copy=['LIVE OPENAI','Waiting for the model’s next tool call','The page shows tool actions as the server reports them.'];
  if(discovery){
    copy=['BREADTH-FIRST SEARCH','Found the shipping rule','A queue controls the order in which BFS visits the linked files.'];
    evidence=pills(discovery.data.result.discovered.map(x=>x.split('/').at(-1)));
  }
  const actualOrder=es.findLast(e=>e.algorithm==='Topological Sort'&&e.data.order?.length===3)?.data.order;
  if(plan){
    copy=['DEPENDENCY GRAPH + TOPOLOGICAL SORT','Check what must happen first','The plan can only run when each prerequisite is finished.'];
    if(actualOrder)evidence=pills(actualOrder.map(id=>({read_file:'Read rule',patch_rule:'Fix rule',run_tests:'Run tests'}[state.tasks[id].tool])));
    const ready=state.queue.map(id=>state.tasks[id]?.title).filter(Boolean);
    if(ready.length)evidence+='<small>Ready queue: '+esc(ready.join(', '))+'</small>';
  }
  if(read&&!patch){copy=['READY QUEUE + TOOL LOOKUP','Opened the original rule','The read tool returned the rule as data. This is what the agent will change.'];evidence=pills([expr(rule)]);}
  if(patch){
    copy=['BINARY SEARCH TREE + EDIT','Changed the shipping rule','A BST lookup found the registered edit tool. The checkout recomputes from the new rule.'];
    const tool=es.findLastIndex(e=>e.kind==='tool_call'&&e.data.name==='patch_rule');
    const bst=[];for(let i=tool-1;i>=0&&es[i].algorithm==='BST';i--){const e=es[i];const id=e.data.node;const key=e.graph?.nodes.find(n=>n.id===id)?.key;if(key&&!bst.includes(key))bst.unshift(key);}
    evidence=(bst.length?pills(bst):'')+'<div class="stage-diff"><del>'+esc(expr(JSON.parse(patch.data.before)))+'</del><ins>'+esc(expr(JSON.parse(patch.data.after)))+'</ins></div>';
  }
  if(verification&&verification.state.revision===state.revision){
    const passed=verification.data.passed;
    copy=[passed?'VERIFIED ON REVISION '+state.revision:'TEST FAILED → REPAIR',passed?'All '+state.tests.length+' tests passed':state.tests.some(t=>t.subtotal===50&&!t.passed)?'The $50 check failed':'A checkout test failed','The suite computed actual shipping for these five orders.'];
    evidence='<div class="stage-cases">'+state.tests.map(t=>'<span data-pass="'+t.passed+'" title="Expected '+money(t.expected)+', actual '+money(t.actual)+'">'+(t.passed?'✓ ':'× ')+money(t.subtotal)+'</span>').join('')+'</div>';
  }
  if(blocked){copy=['DFS + STRONGLY CONNECTED COMPONENTS','Circular plan blocked','No task can satisfy its prerequisites, so no edit is made.'];const name=id=>({read_file:'Read',patch_rule:'Fix',run_tests:'Test'}[state.tasks[id]?.tool]||'Task '+id);
    const group=blocked.data.cyclicComponents?.[0]||[];
    evidence='<div class="stage-cases stage-cycle">'+state.edges.filter(([a,b])=>group.includes(a)&&group.includes(b)).map(([a,b])=>'<span>'+esc(name(a)+' → '+name(b))+'</span>').join('')+'</div>';}
  if(error||done&&!last.data.verified&&!blocked){copy=['RUN NOT VERIFIED',error?.title||'Agent stopped without a verified fix',error?.detail||last.detail];evidence='';}
  [$('stageConcept'),$('stageAction'),$('stageDetail')].forEach((el,i)=>{if(el.textContent!==copy[i])el.textContent=copy[i];});
  if($('stageEvidence').innerHTML!==evidence)$('stageEvidence').innerHTML=evidence;
  $('stageProvider').textContent=mode==='live'?'LIVE OPENAI':'LOCAL AGENT';
  $('stageConnect').hidden=offlineFile;$('stageConnect').textContent=mode==='live'?'Switch to offline agent':'Use live OpenAI ↗';
  $('stageScenario').disabled=mode==='live'||autoplay||busy;$('stageStep').hidden=mode==='live';$('stageStep').disabled=autoplay||done;
  $('stageReset').disabled=busy;
  $('stageRun').textContent=busy?'■ Cancel run':autoplay?'Ⅱ Pause':done?'⟳ Run again':stageRun?'▶ Continue':'▶ Run agent';
  $('stageFootnote').textContent=mode==='live'?'OpenAI chooses tool calls. The sandbox runs each tool and reports its actual result.':'Local rules choose actions. The tools, edit, and tests run in a sandbox.';
}
$('stageRun').onclick=()=>{if(mode==='live'){if(busy){cancelLive();renderStage();return;}return startRun('stage');}
  if(autoplay){stopStage();return renderStage();}
  if(stageRun?.session.events.at(-1)?.kind==='complete')resetStage();
  autoplay=true;stageTick();
};
$('stageStep').onclick=stageTick;$('stageReset').onclick=resetStage;$('stageScenario').onchange=resetStage;
$('stageLab').onclick=()=>setPage('workspace');
$('stageConnect').onclick=()=>{if(mode==='live'){if(busy)cancelLive();setMode('demo');resetStage();}else openConnection();};
$('stageFullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast('Full screen is unavailable.');}};
document.addEventListener('fullscreenchange',()=>$('stageFullscreen').textContent=document.fullscreenElement?'Exit full screen':'Full screen');
all('[data-subtotal]').forEach(b=>b.onclick=()=>{subtotal=Number(b.dataset.subtotal);renderStage();});
document.querySelector('.stage-logo').onclick=e=>{e.preventDefault();setPage('stage');};
render();setPage(location.hash.slice(1)==='workspace'?'stage':location.hash.slice(1));loadConfig();loadBenchmarks();
