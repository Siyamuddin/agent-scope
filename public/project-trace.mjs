// Presentation only: every displayed value comes from the selected core frame.
// This module never advances the agent or changes an uploaded/working file.
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const list=value=>Array.isArray(value)?value:[];
const has=(values,value)=>list(values).includes(value);
const distance=value=>value===null||value===Infinity?'∞':String(value??'—');
let renderId=0;

function nameOf(data,id){
  if(data.algorithm==='BST')return list(data.snapshot.nodes).find(node=>node.id===id)?.key??`node ${id}`;
  return data.labels?.[id]??`vertex ${id}`;
}
function shorten(value,max=23){const text=String(value);return text.length>max?text.slice(0,max-1)+'…':text;}
function tokens(values,data,kind=''){
  if(!Array.isArray(values))return '<span class="state-empty">Not recorded in this frame</span>';
  const items=list(values);
  if(!items.length)return '<span class="state-empty">Empty</span>';
  return items.map((id,index)=>{
    const marker=kind==='queue'?(index===0?'front':'')+(index===items.length-1?(items.length===1?' · back':'back'):''):kind==='stack'?(index===0?'bottom':'')+(index===items.length-1?(items.length===1?' · top':'top'):''):'';
    const state=kind==='queue'&&index===0?'head':kind==='stack'&&index===items.length-1?'top':kind==='order'?'good':'';
    return `<span class="state-token ${state}" title="${esc(nameOf(data,id))}">${esc(nameOf(data,id))}${marker?` <small>· ${esc(marker)}</small>`:''}</span>`;
  }).join('');
}
function card(title,contents,small='',wide=false){return `<section class="state-card${wide?' wide':''}"><h4>${esc(title)}${small?`<span>${esc(small)}</span>`:''}</h4>${contents}</section>`;}
function valueCard(title,values,data,kind,small=''){return card(title,`<div class="state-values">${tokens(values,data,kind)}</div>`,small);}
function table(headers,rows){return `<table class="state-table"><thead><tr>${headers.map(text=>`<th scope="col">${esc(text)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(text=>`<td>${esc(text)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}

function renderState(data){
  const s=data.snapshot,algorithm=data.algorithm;
  if(algorithm==='BST'){
    const current=list(s.nodes).find(node=>node.id===s.node);
    const outcome=s.type==='found'?`Resolved handler ${current?.value??'—'}`:s.type==='missing'?'No matching tool':current?`Compare with ${current.key}`:'Begin lookup';
    return valueCard('Lookup path',s.path,data,'order',`${list(s.path).length} comparison(s)`)+card('Lookup result',`<div class="state-values"><span class="state-token${s.type==='found'?' good':s.type==='missing'?' cycle':''}">${esc(outcome)}</span></div>`,`Requested: ${data.tool}`);
  }
  if(algorithm==='BFS'){
    const rows=data.labels.map((label,id)=>[`${id} · ${label}`,distance(s.distances?.[id]),s.parents?.[id]>=0?nameOf(data,s.parents[id]):'—']);
    return valueCard('FIFO queue',s.queue,data,'queue','front → back')+valueCard('Visited order',s.visited,data,'order','dequeued vertices')+card('Distance and parent',table(['Vertex','Distance','Parent'],rows),'∞ = undiscovered',true);
  }
  if(algorithm==='DFS'||algorithm==='SCC'&&s.phase==='finish-order'){
    if(!Array.isArray(s.colors))return card('SCC first pass','<p class="state-empty">Await the first DFS snapshot. This pass marker does not record colors, timestamps or a stack.</p>','state not recorded',true);
    const colors=['white','gray','black'];
    const rows=data.labels.map((label,id)=>[label,colors[s.colors[id]]??'—',s.discovery?.[id]||'—',s.finish?.[id]||'—']);
    return valueCard('DFS stack',s.stack,data,'stack','bottom → top')+valueCard('Discovered order',s.visited,data,'order',algorithm==='SCC'?'SCC · first pass':'white → gray → black')+card('DFS timestamps',table(['Task','Color','Discover','Finish'],rows),'— = not assigned',true);
  }
  if(algorithm==='TOPO'){
    const rows=data.labels.map((label,id)=>[label,s.indegree?.[id]??'—',has(s.order,id)?'scheduled':has(s.queue,id)?'ready':'waiting']);
    return valueCard('Ready queue',s.queue,data,'queue','front → back')+valueCard('Computed order',s.order,data,'order','scheduling only')+card('Remaining prerequisites',table(['Task','In-degree','State'],rows),'0 may enter the ready queue',true);
  }
  if(algorithm==='SCC'){
    const components=list(s.components);
    const groups=components.length?components.map((group,index)=>`<div class="component-group"><strong>C${index+1}</strong>${tokens(group,data,'order')}</div>`).join(''):'<span class="state-empty">No component assigned yet</span>';
    return valueCard('Second-pass stack',s.stack,data,'stack','bottom → top')+card('Kosaraju pass','<div class="state-values"><span class="state-token">2 · reversed graph</span></div>','decreasing first-pass finish time')+card('Components discovered',groups,`${components.length} group(s)`,true);
  }
  return '';
}

function bstLayout(data,compact){
  const nodes=list(data.snapshot.nodes),placed=[];let rank=0,maxDepth=0;
  const width=compact?360:700,inset=compact?54:90;
  const find=id=>nodes.find(node=>node.id===id);
  function visit(id,depth){
    if(id<0||depth>nodes.length)return;
    const node=find(id);if(!node)return;
    visit(node.left,depth+1);
    const x=nodes.length===1?width/2:inset+rank*(width-inset*2)/(nodes.length-1);
    placed.push({id:node.id,label:node.key,kind:'tool',x,y:45+depth*87,w:compact?94:132,h:48,node});
    rank++;maxDepth=Math.max(maxDepth,depth);visit(node.right,depth+1);
  }
  visit(data.snapshot.root,0);
  const edges=[];for(const node of nodes)for(const child of [node.left,node.right])if(child>=0)edges.push([node.id,child]);
  return {nodes:placed,edges,edgeKinds:[],width,height:Math.max(280,90+maxDepth*87)};
}
function graphLayout(data,compact){
  const labels=list(data.labels),kinds=list(data.nodeKinds),nodes=[];
  const width=compact?360:700;
  if(kinds[0]==='workspace'){
    const fileIds=[],missingIds=[];
    for(let id=0;id<labels.length;id++)if(kinds[id]==='file')fileIds.push(id);else if(kinds[id]==='missing')missingIds.push(id);
    const rows=Math.max(fileIds.length,missingIds.length);
    const height=compact?Math.max(238,rows*68+105):Math.max(280,rows*69+45);
    nodes.push({id:0,label:labels[0],kind:'workspace',x:compact?180:105,y:compact?43:height/2,w:174,h:58});
    const columns=compact?[[fileIds,92],[missingIds,272]]:[[fileIds,350],[missingIds,595]];
    for(const [ids,x] of columns)for(let i=0;i<ids.length;i++){
      const id=ids[i];
      const y=compact?121+i*68:38+(height-76)*(i+1)/(ids.length+1);
      nodes.push({id,label:labels[id],kind:kinds[id],x,y,w:compact?148:176,h:52});
    }
    return {nodes,edges:list(data.edges),edgeKinds:list(data.edgeKinds),width,height};
  }
  const triangle=compact?[[88,72],[272,72],[180,198]]:[[150,76],[550,76],[350,205]];
  const positions=labels.length===3?triangle:labels.map((_,i)=>[95+i*(width-190)/Math.max(1,labels.length-1),135]);
  for(let id=0;id<labels.length;id++)nodes.push({id,label:labels[id],kind:'task',x:positions[id][0],y:positions[id][1],w:compact?150:184,h:54});
  return {nodes,edges:list(data.edges),edgeKinds:list(data.edgeKinds),width,height:compact?253:280};
}
function componentFor(s,id){return Number.isInteger(s.componentOf?.[id])?s.componentOf[id]:-1;}
function cyclicComponent(data,id){
  const s=data.snapshot,component=componentFor(s,id),group=list(s.components)[component];
  if(!group||!['cycle','done'].includes(s.type))return false;
  if(s.type==='cycle'&&component!==componentFor(s,s.node))return false;
  return group.length>1||list(data.edges).some(([u,v])=>u===id&&v===id);
}
function nodeClass(data,node){
  const s=data.snapshot,classes=['graph-node'];
  const visited=s.colors?s.colors[node.id]===2:has(s.visited,node.id);
  if(visited)classes.push('visited');
  if(has(s.queue,node.id)||has(s.stack,node.id))classes.push('queued');
  const component=componentFor(s,node.id);
  if(data.algorithm==='SCC'&&component>=0)classes.push(`component-${component%3}`);
  if(cyclicComponent(data,node.id))classes.push('cycle');
  if(node.kind==='missing')classes.push('missing');
  if(node.id===s.node)classes.push('current');
  return classes.join(' ');
}
function nodeMeta(data,node,compact){
  const s=data.snapshot;
  if(data.algorithm==='BST'){
    const handler=compact&&node.id===s.root?'#':'handler ';
    return `${node.id===s.root?'root · ':''}${handler}${node.node.value}`;
  }
  if(data.algorithm==='BFS'){
    const kind=node.kind==='workspace'?'virtual root':node.kind==='missing'?(compact?'missing':'missing target'):(compact?'file':'uploaded file');
    return `${kind} · d ${distance(s.distances?.[node.id])}`;
  }
  if(data.algorithm==='TOPO')return `in-degree ${s.indegree?.[node.id]??'—'}${!compact&&has(s.order,node.id)?' · scheduled':''}`;
  if(data.algorithm==='SCC'&&s.phase==='transpose')return componentFor(s,node.id)<0?'unassigned':`component ${componentFor(s,node.id)+1}`;
  if(!Array.isArray(s.colors))return 'state not recorded';
  return `${['white','gray','black'][s.colors[node.id]]??'—'} · d${s.discovery?.[node.id]||'—'} / f${s.finish?.[node.id]||'—'}`;
}
function edgePath(from,to,reciprocal,compact){
  if(from.id===to.id){
    const x=from.x+from.w/2-12,y=from.y-from.h/2;
    const height=compact?42:60,reach=compact?31:62;
    return `M ${x} ${y+9} C ${x+reach} ${y-height}, ${x-45} ${y-height}, ${x-34} ${y}`;
  }
  if(compact&&from.kind==='workspace'){
    return `M ${from.x} ${from.y+from.h/2+4} H 7 V ${to.y} H ${to.x-to.w/2-6}`;
  }
  const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy)||1;
  const startScale=Math.min(dx?(from.w/2+4)/Math.abs(dx):Infinity,dy?(from.h/2+4)/Math.abs(dy):Infinity);
  const endScale=Math.min(dx?(to.w/2+8)/Math.abs(dx):Infinity,dy?(to.h/2+8)/Math.abs(dy):Infinity);
  const x1=from.x+dx*startScale,y1=from.y+dy*startScale,x2=to.x-dx*endScale,y2=to.y-dy*endScale;
  if(reciprocal)return `M ${x1} ${y1} Q ${(x1+x2)/2-dy/length*25} ${(y1+y2)/2+dx/length*25} ${x2} ${y2}`;
  if(Math.abs(dx)<5){
    const curve=compact?22:58;
    return `M ${from.x+from.w/2} ${from.y} C ${from.x+from.w/2+curve} ${from.y}, ${to.x+to.w/2+curve} ${to.y}, ${to.x+to.w/2+5} ${to.y}`;
  }
  return `M ${x1} ${y1} L ${x2} ${y2}`;
}
function renderGraph(data,compact){
  const layout=data.algorithm==='BST'?bstLayout(data,compact):graphLayout(data,compact),s=data.snapshot;
  const marker=`trace-arrow-${++renderId}`;
  const definitions=['normal','active','back'].map(type=>`<marker id="${marker}-${type}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path class="graph-marker ${type}" d="M0,0 L8,4 L0,8 Z"/></marker>`).join('');
  const edges=layout.edges.map(([u,v],index)=>{
    const from=layout.nodes.find(node=>node.id===u),to=layout.nodes.find(node=>node.id===v);if(!from||!to)return '';
    const current=s.edge?.[0]===u&&s.edge?.[1]===v;
    const path=data.algorithm==='BST'&&list(s.path).some((id,i)=>i>0&&id===v&&s.path[i-1]===u);
    const back=current&&s.type==='back-edge',active=current||path,kind=layout.edgeKinds[index];
    const reciprocal=layout.edges.some(([a,b])=>a===v&&b===u);
    return `<path class="graph-edge${kind==='contains'?' contains':''}${active?' active':''}${back?' back':''}" d="${edgePath(from,to,reciprocal,compact)}" marker-end="url(#${marker}-${back?'back':active?'active':'normal'})"><title>${esc(from.label)} → ${esc(to.label)}${kind?' · '+esc(kind):''}</title></path>`;
  }).join('');
  const nodes=layout.nodes.map(node=>{
    const label=shorten(node.label,node.kind==='tool'?13:compact&&node.kind!=='workspace'?15:17);
    const meta=esc(nodeMeta(data,node,compact));
    return `<g class="${nodeClass(data,node)}" transform="translate(${node.x},${node.y})"><title>${esc(node.label)} · ${meta}</title><rect x="${-node.w/2}" y="${-node.h/2}" width="${node.w}" height="${node.h}" rx="${node.kind==='workspace'?19:8}"${node.kind==='workspace'?' stroke-dasharray="2 3"':''}/><text class="node-name" text-anchor="middle" y="-3">${esc(label)}</text><text class="node-meta" text-anchor="middle" y="15">${meta}</text></g>`;
  }).join('');
  const caption=`${layout.nodes.length} vertices · ${layout.edges.length} ${compact?'edges':'directed edges'}${data.algorithm==='SCC'&&s.phase==='transpose'?' · reversed graph':''}`;
  return `<svg viewBox="0 0 ${layout.width} ${layout.height}"${compact?' data-compact':''} role="img" aria-label="${esc(data.algorithm+' graph snapshot: '+caption)}"><defs>${definitions}</defs>${edges}${nodes}<text class="graph-caption" x="18" y="${layout.height-12}">${esc(caption)}</text></svg>`;
}

function operation(data){
  const s=data.snapshot,node=nameOf(data,s.node),edge=s.edge,from=edge?nameOf(data,edge[0]):'',to=edge?nameOf(data,edge[1]):'';
  if(data.algorithm==='BST'){
    if(s.type==='found')return `The name “${data.tool}” matches “${node}”. Return this node’s stored handler index to dispatch the tool.`;
    if(s.type==='missing')return `The lookup reached an empty child without finding “${data.tool}”. The harness rejects the request.`;
    if(data.tool===node)return `“${data.tool}” = “${node}”: the names match. The next recorded event returns this node’s handler index.`;
    return `“${data.tool}” ${data.tool<node?'<':'>'} “${node}” in lexicographic order, so the lookup follows the ${data.tool<node?'left':'right'} child next. The highlighted path contains only comparisons already recorded.`;
  }
  if(data.algorithm==='BFS'){
    if(s.type==='enqueue')return edge?`Discover “${node}” through “${from}”, assign distance ${distance(s.distances?.[s.node])}, and add it to the back of the queue.`:`Discover “${node}” at distance 0 and place it in the FIFO queue.`;
    if(s.type==='visit')return `Remove “${node}” from the front of the queue. Its outgoing graph edges are inspected next.`;
    if(s.type==='skip')return `“${to}” was already discovered. Inspecting ${from} → ${to} does not add a duplicate queue entry.`;
    return `The queue is empty. BFS visited ${list(s.visited).length} of ${data.labels.length} vertices. Ghost targets remain graph metadata; only uploaded files can be read.`;
  }
  if(data.algorithm==='TOPO'){
    if(s.type==='ready')return 'Count incoming prerequisites. Put every task with in-degree 0 into the ready queue.';
    if(s.type==='schedule')return `Remove “${node}” from the ready queue and append it to the computed task order. This step schedules a task; it does not execute its file tool.`;
    if(s.type==='unlock')return `Remove the dependency ${from} → ${to}. “${to}” now has in-degree 0, so it joins the ready queue.`;
    if(s.type==='decrement')return `Remove the dependency ${from} → ${to}. “${to}” still has ${s.indegree?.[edge?.[1]]??'unresolved'} prerequisite(s).`;
    if(s.type==='blocked')return 'The ready queue is empty while some tasks remain unscheduled. A complete prerequisite order does not exist.';
    return `A valid order of ${list(s.order).length} tasks has been computed. The harness retains this order to gate subsequent file actions.`;
  }
  if(data.algorithm==='SCC'&&s.phase==='transpose'){
    if(s.type==='transpose')return 'Reverse every edge. The displayed arrows now show the transposed graph; the second pass starts in decreasing first-pass finish time.';
    if(s.type==='component-start')return `Start component ${componentFor(s,s.node)+1} at “${node}” and push it onto the second-pass stack.`;
    if(s.type==='component-add')return `Follow the reversed edge ${from} → ${to}. Assign “${node}” to component ${componentFor(s,s.node)+1}.`;
    if(s.type==='finish')return `Finish “${node}” in the current component and pop its stack frame.`;
    if(s.type==='cycle')return `Component ${componentFor(s,s.node)+1} contains a directed cycle. These mutually dependent tasks block the proposed plan.`;
    if(s.type==='component-done')return `Component ${componentFor(s,s.node)+1} is a single task without a self-loop.`;
    return `The second pass has grouped the tasks into ${list(s.components).length} strongly connected component(s).`;
  }
  const prefix=data.algorithm==='SCC'?'SCC pass 1: ':'';
  if(s.type==='start'||s.type==='pass')return prefix+'Begin a DFS forest. White tasks are unvisited, gray tasks are on the active stack, and black tasks have finished.';
  if(s.type==='discover')return prefix+(edge?`Follow ${from} → ${to}; color “${node}” gray, record its discovery time, and push it onto the stack.`:`Start at “${node}”; color it gray, record its discovery time, and push it onto the stack.`);
  if(s.type==='back-edge')return prefix+`The edge ${from} → ${to} reaches a gray ancestor. This back edge proves a directed cycle in the proposed plan.`;
  if(s.type==='finish')return prefix+`All outgoing edges of “${node}” have been inspected. Color it black, record finish time ${s.finish?.[s.node]??'—'}, and pop its frame.`;
  if(s.type==='skip')return prefix+`“${to}” is already black (finished). Continue the current DFS frame without revisiting it.`;
  return prefix+(s.message||'The depth-first traversal is complete.');
}

function pseudocode(data){
  const s=data.snapshot;let lines,selected;
  if(data.algorithm==='BST'){
    lines=['node ← root','compare requested name with node.key','if equal: return node.handler','otherwise follow left or right child','if no node: reject unknown tool'];
    selected=s.type==='found'?2:s.type==='missing'?4:1;
  }else if(data.algorithm==='BFS'){
    lines=['discover source; enqueue(source)','u ← dequeue front; visit u','for each outgoing neighbor v','if unseen: set parent and distance','enqueue v at back; otherwise skip','stop when queue is empty'];
    selected=s.type==='visit'?1:s.type==='enqueue'?(s.edge?4:0):s.type==='skip'?4:5;
  }else if(data.algorithm==='TOPO'){
    lines=['count indegrees; enqueue all zeros','u ← dequeue; append u to order','for every edge u → v: indegree[v]--','if indegree[v] = 0: enqueue(v)','accept only a complete task order'];
    selected=s.type==='ready'?0:s.type==='schedule'?1:s.type==='unlock'?3:s.type==='decrement'?2:4;
  }else if(data.algorithm==='SCC'){
    lines=['DFS original graph; record finish times','transpose: reverse every edge','take next unassigned task by finish time','DFS transposed graph; assign a component','classify multi-node groups / self-loops'];
    selected=s.phase==='finish-order'?0:s.type==='transpose'?1:s.type==='component-start'?2:['cycle','component-done','done'].includes(s.type)?4:3;
  }else{
    lines=['start each unvisited DFS tree','gray; record discovery; push frame','inspect next outgoing edge','gray neighbor: record a back edge','when finished: black; timestamp; pop','finish after every component is visited'];
    selected=s.type==='start'?0:s.type==='discover'?1:s.type==='back-edge'?3:s.type==='finish'?4:s.type==='skip'?2:5;
  }
  return lines.map((line,index)=>`<li${index===selected?' class="current" aria-current="step"':''}>${esc(line)}</li>`).join('');
}

function legend(data){
  let html='<span class="legend-item"><i class="legend-dot current"></i>Current operation</span><span class="legend-item"><i class="legend-dot queued"></i>Queued / on stack</span><span class="legend-item"><i class="legend-dot done"></i>Visited / finished</span>';
  if(data.algorithm==='BFS')html+='<span class="legend-item"><i class="legend-dot missing"></i>Missing target</span><span class="legend-item"><i class="legend-line dashed"></i>Contains</span><span class="legend-item"><i class="legend-line"></i>Stylesheet reference</span><span class="legend-note">Rounded virtual root = uploaded inventory. Dashed target = absent file, never readable.</span>';
  else if(data.algorithm==='SCC')html+='<span class="legend-note">Component colors show assigned groups. Red marks a diagnosed cycle; pass 2 uses reversed arrows.</span>';
  else if(data.algorithm==='DFS')html+='<span class="legend-note">Gray = active stack; black = finished. A highlighted red back edge proves a cycle.</span>';
  else if(data.algorithm==='BST')html+='<span class="legend-note">Highlighted edges follow the recorded comparison path. Node labels are registered tool names.</span>';
  return html;
}

export function renderAlgorithm(frame,currentEvent,compact){
  const data=frame?.data;
  const showingSnapshot=currentEvent?.kind==='algorithm'&&Boolean(data?.snapshot);
  const operationName=showingSnapshot?data.snapshot.type.replaceAll('-',' '):'';

  $('algorithmTitle').textContent=frame?.title||'Trace';
  $('currentEvent').hidden=!currentEvent;
  $('currentEvent').toggleAttribute('data-error',['error','rejected','blocked'].includes(currentEvent?.kind));
  $('action').textContent=operationName
    ?operationName[0].toUpperCase()+operationName.slice(1)
    :currentEvent?.title||'';
  $('detail').textContent=showingSnapshot?operation(data):currentEvent?.detail||'';
  $('traceEmpty').hidden=Boolean(currentEvent);
  $('algorithmDetail').hidden=!data?.snapshot;
  $('snapshotPosition').textContent=data?.snapshot
    ?`${showingSnapshot?'Snapshot':'Last snapshot'} ${data.step} / ${data.total}`
    :'';

  if(data?.snapshot){
    $('graph').innerHTML=renderGraph(data,compact);
    $('graphLegend').innerHTML=legend(data);
    $('state').innerHTML=renderState(data);
    $('pseudocode').innerHTML=pseudocode(data);
    $('purpose').textContent=data.complexity;
  }
}
