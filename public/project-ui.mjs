import {SAMPLE,PROJECT_GOAL,cleanProject,stylesheets,localPath,createLocalProjectAgent} from './project-core.mjs';
import {renderAlgorithm} from './project-trace.mjs';
import {measureBFS} from './project-benchmark.mjs';

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const offline=Boolean(globalThis.AGENTSCOPE_OFFLINE);
const entry=files=>files['index.html']!==undefined?'index.html':Object.keys(files).find(f=>/\.html$/i.test(f));
let original=cleanProject(SAMPLE),working={...original},events=[],cursor=-1,generation=0;
let local=null,controller=null,timer=null,playing=false,started=false,sourceDone=false,stopped=false,liveStreaming=false;
let runMode='local',replayLimit=null,liveConfigured=false,statusOverride='',selectedRead='',selectedDiff='',afterDocument='';
let visibleReads=[],visibleChanges=[],latestCheck=null,visibleRevision=0;

// This allowlist is a UI-only sanitizer, not a core data structure implementation.
const allowed=new Set(['main','div','section','article','header','footer','nav','aside','h1','h2','h3','h4','p','span','strong','em','small','b','i','ul','ol','li','button','br','hr','blockquote','pre','code','table','thead','tbody','tr','th','td','figure','figcaption','a','label']);
const drop=new Set(['script','style','link','meta','iframe','embed','object','svg','math','img','video','audio','source','form','template','base']);
function sanitizedBody(source){
  const template=document.createElement('template');
  template.innerHTML=source.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1]??source;
  function sanitize(node){
    if(node.nodeType===3)return esc(node.textContent);
    if(node.nodeType!==1||drop.has(node.localName))return '';
    const tag=node.localName==='a'?'span':node.localName;
    const children=[...node.childNodes].map(sanitize).join('');
    if(!allowed.has(tag))return children;
    const attrs=['class','id'].map(name=>node.hasAttribute(name)?' '+name+'="'+esc(node.getAttribute(name))+'"':'').join('');
    return '<'+tag+attrs+'>'+(['br','hr'].includes(tag)?'':children+'</'+tag+'>');
  }
  return [...template.content.childNodes].map(sanitize).join('');
}
function preview(files){
  const html=files[entry(files)]||'';
  const css=stylesheets(html).map(({href})=>/\.css$/i.test(href)&&Object.hasOwn(files,localPath(href))?files[localPath(href)]:'').join('\n').replace(/<\/style/gi,'<\\/style');
  return '<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><style>'+css+'</style></head><body>'+sanitizedBody(html)+'</body></html>';
}

function cancelSource(){
  generation++;
  clearTimeout(timer);timer=null;playing=false;replayLimit=null;
  controller?.abort();controller=null;local=null;liveStreaming=false;
}
function resetRecording(){
  cancelSource();events=[];cursor=-1;started=false;sourceDone=false;stopped=false;
  statusOverride='';selectedRead='';selectedDiff='';runMode=$('mode').value;
}
function loadProject(raw,preset='custom'){
  const safe=cleanProject(raw);
  resetRecording();original=safe;working={...original};afterDocument='';
  $('scenario').value=preset;
  $('before').srcdoc=preview(original);
  $('projectFiles').innerHTML=Object.keys(original).map(name=>'<span>'+esc(name)+'</span>').join('');
  const notes={repair:'One missing link. One uploaded CSS file. A minimal, visible repair.',cycle:'Deliberate plan fault: Check → Read closes a loop. The real validator must stop the edit.',missing:'The CSS file is absent. The local agent must explain why it cannot choose a replacement.',custom:'Your uploaded files · at most 6 HTML/CSS files, 10 KB total.'};
  $('scenarioNote').textContent=notes[preset]||notes.custom;
  render();
}
function loadPreset(){
  const preset=$('scenario').value==='custom'?'repair':$('scenario').value;
  $('mode').value='local';$('upload').value='';$('goal').value=PROJECT_GOAL;
  syncMode();loadProject(preset==='missing'?{'index.html':SAMPLE['index.html']}:SAMPLE,preset);
}
function syncMode(){
  const live=$('mode').value==='live';
  $('tokenLabel').hidden=!live;$('goal').readOnly=!live;
  $('modeBadge').textContent=live?'LIVE OPENAI':'LOCAL RULES';
  $('modeBadge').classList.toggle('live',live);
}

function statusText(){
  if(statusOverride)return statusOverride;
  if(stopped)return 'Stopped. Recorded events remain available; no further local tools will run.';
  if(!started)return 'Ready. Run the agent, or press Step to start paused.';
  if(cursor===events.length-1&&sourceDone)return 'Recording complete. Replay, jump to an algorithm, or download the visible change.';
  if(runMode==='live')return playing?'Live trace playing. The server can produce events ahead of the display.':'Trace paused. The live server may still be running; Stop aborts the request.';
  return playing?'Local rules running. The next tool waits for the current batch of snapshots.':'Paused. Step through this batch; the next local tool waits until its end.';
}
function controls(){
  const atEnd=cursor>=events.length-1;
  $('back').disabled=cursor<0;
  $('step').disabled=started&&sourceDone&&atEnd;
  $('play').disabled=started&&sourceDone&&atEnd;
  $('replay').disabled=events.length===0;
  $('run').disabled=started&&!sourceDone&&!stopped;
  $('run').textContent=started?'▶ Run again':'▶ Run agent';
  $('stop').hidden=!started||sourceDone||stopped;
  $('goal').disabled=started&&!sourceDone&&!stopped;
  $('token').disabled=started&&!sourceDone&&!stopped;
  $('playText').textContent=playing?'Pause':'Play';$('playIcon').textContent=playing?'Ⅱ':'▶';
  $('eventCount').textContent=events.length?`${cursor+1} / ${events.length}${!sourceDone?' +':''} events`:'No events yet';
  $('playbackNote').textContent=!started?'Step also starts a run':runMode==='live'?(liveStreaming?'Server may run while paused':'Live response recorded'):replayLimit!==null?'Replaying recorded events':'Local tools wait for playback';
  $('status').textContent=statusText();
  $('scrubber').max=String(events.length);$('scrubber').value=String(cursor+1);$('scrubber').disabled=!events.length;
  $('scrubberValue').textContent=cursor<0?'Before first event':`${cursor+1} of ${events.length}`;
  const current=events[cursor];
  for(const button of $('shortcuts').querySelectorAll('[data-algorithm]')){
    const algorithm=button.dataset.algorithm;
    button.disabled=!events.some(e=>algorithm==='edit'?e.kind==='edit':e.kind==='algorithm'&&e.data.algorithm===algorithm);
    button.classList.toggle('active',algorithm==='edit'?current?.kind==='edit':current?.kind==='algorithm'&&current.data.algorithm===algorithm);
  }
}

// Event history is append-only. Rewinding projects its prefix; no tool is rerun.
function projectVisiblePrefix(){
  working={...original};visibleReads=[];visibleRevision=0;latestCheck=null;
  let frame=null,result=null,blocked=null,lastEdit=null,lastFailure=null;
  for(let i=0;i<=cursor;i++){
    const event=events[i],data=event.data||{};
    if(event.kind==='algorithm')frame=event;
    if(event.kind==='plan'){blocked=null;lastFailure=null;}
    if(['read','edit','check'].includes(event.kind))lastFailure=null;
    if(event.kind==='read'&&typeof data.content==='string'){
      const prior=visibleReads.findIndex(r=>r.file===data.file);
      const read={file:data.file,content:data.content,event:i};
      if(prior<0)visibleReads.push(read);else visibleReads[prior]=read;
    }
    if(event.kind==='edit'&&Object.hasOwn(original,data.file)&&typeof data.after==='string'){
      working[data.file]=data.after;visibleRevision=data.revision;lastEdit=data;
    }
    if(event.kind==='check')latestCheck=data;
    if(event.kind==='blocked')blocked=event;
    if(event.kind==='rejected'||event.kind==='error')lastFailure=event;
    if(event.kind==='done')result=data;
  }
  visibleChanges=Object.keys(original).filter(file=>working[file]!==original[file]).map(file=>({file,content:working[file]}));
  return {frame,result,blocked,lastEdit,lastFailure};
}
function render(){
  const current=events[cursor]||null;
  const projected=projectVisiblePrefix();
  $('eventKind').textContent=current?.kind==='algorithm'?current.data.snapshot.type:current?.kind||'START';
  $('action').textContent=current?.title||'One event at a time.';
  $('detail').textContent=current?.detail||'Run or Step to see the real operations behind a file repair. Every graph state comes from an executed algorithm.';
  $('action').closest('.current-event').classList.toggle('error',['error','rejected','blocked'].includes(current?.kind));
  renderAlgorithm(projected.frame,current);
  const nextPreview=preview(working);
  if(nextPreview!==afterDocument){$('after').srcdoc=nextPreview;afterDocument=nextPreview;}
  const checked=latestCheck?.passed&&latestCheck.revision===visibleRevision;
  $('afterState').textContent=checked?'Links checked':visibleChanges.length?'Edited · unchecked':'Unchanged';
  $('afterState').className='mini-badge'+(checked?' passed':visibleChanges.length?' changed':'');
  renderSource();renderChanges(checked);renderResult(projected,checked);renderTimeline();controls();
}
function populateSelect(id,items,selected,placeholder){
  const select=$(id);
  const desired=items.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join('')||'<option>'+esc(placeholder)+'</option>';
  if(select.innerHTML!==desired)select.innerHTML=desired;
  select.disabled=!items.length;
  if(items.length)select.value=selected;
}
function renderSource(){
  const current=events[cursor];
  if(current?.kind==='read')selectedRead=current.data.file;
  if(!visibleReads.some(r=>r.file===selectedRead))selectedRead=visibleReads.at(-1)?.file||'';
  populateSelect('readFile',visibleReads.map(r=>r.file),selectedRead,'No file opened yet');
  const read=visibleReads.find(r=>r.file===selectedRead);
  $('readCode').textContent=read?.content||'The agent has not opened a file yet.';
  $('readCaption').textContent=read?`Actual read result · ${read.file} · event ${read.event+1}`:'Source appears only after an actual read event.';
}
function characterDiff(before,after){
  let start=0,endBefore=before.length,endAfter=after.length;
  while(start<endBefore&&start<endAfter&&before[start]===after[start])start++;
  while(endBefore>start&&endAfter>start&&before[endBefore-1]===after[endAfter-1]){endBefore--;endAfter--;}
  return [esc(before.slice(0,start))+'<mark>'+esc(before.slice(start,endBefore))+'</mark>'+esc(before.slice(endBefore)),esc(after.slice(0,start))+'<mark>'+esc(after.slice(start,endAfter))+'</mark>'+esc(after.slice(endAfter))];
}
function sourceDiff(before,after){
  const oldLines=before.split('\n'),newLines=after.split('\n');
  let start=0,oldEnd=oldLines.length,newEnd=newLines.length;
  while(start<oldEnd&&start<newEnd&&oldLines[start]===newLines[start])start++;
  while(oldEnd>start&&newEnd>start&&oldLines[oldEnd-1]===newLines[newEnd-1]){oldEnd--;newEnd--;}
  const single=oldEnd-start===1&&newEnd-start===1?characterDiff(oldLines[start],newLines[start]):null;
  const side=(lines,end,type,which)=>lines.map((line,index)=>{
    const changed=index>=start&&index<end;
    const content=changed?(single&&index===start?single[which]:'<mark>'+esc(line)+'</mark>'):esc(line);
    return `<div class="code-line${changed?' '+type:''}"><span class="line-number">${index+1}</span><code>${content||' '}</code></div>`;
  }).join('');
  return {html:'<div class="diff-grid"><div class="diff-side"><h4>− ORIGINAL</h4>'+side(oldLines,oldEnd,'removed',0)+'</div><div class="diff-side"><h4>+ VISIBLE WORKING COPY</h4>'+side(newLines,newEnd,'added',1)+'</div></div>',removed:oldEnd-start,added:newEnd-start};
}
function renderChanges(checked,keepSelection=false){
  if(!keepSelection&&events[cursor]?.kind==='edit')selectedDiff=events[cursor].data.file;
  if(!visibleChanges.some(c=>c.file===selectedDiff))selectedDiff=visibleChanges.at(-1)?.file||'';
  populateSelect('changedFile',visibleChanges.map(c=>c.file),selectedDiff,'No edits yet');
  if(selectedDiff){
    const diff=sourceDiff(original[selectedDiff],working[selectedDiff]);
    $('diff').innerHTML=diff.html;
    $('diffCaption').textContent=`${selectedDiff} · ${diff.removed} removed / ${diff.added} added line${diff.added===1?'':'s'} · exact source difference`;
  }else{
    $('diff').innerHTML='<div class="diff-empty">No source has changed at this event.</div>';
    $('diffCaption').textContent='Removed and added text appear when the edit becomes visible.';
  }
  $('downloads').replaceChildren();
  for(const change of visibleChanges){
    const button=document.createElement('button');button.type='button';button.textContent='↓ Download '+change.file;
    button.addEventListener('click',()=>download(change.file,change.content));$('downloads').append(button);
  }
  if(visibleChanges.length){const note=document.createElement('small');note.textContent=checked?'Local links checked':'Visible copy · not verified';$('downloads').append(note);}
}
function download(file,content){
  const url=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=file;document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function renderResult({result,blocked,lastFailure},checked){
  let title='No file changes yet.',detail='The original upload stays untouched. Any download is a separate working copy.',style='',icon='○';
  if(visibleChanges.length){title='Working copy updated. Checks are pending.';detail='Inspect the exact removed and added source above. Downloads match this selected event.';style='pending';icon='↗';}
  if(checked){title='Local stylesheet links resolve.';detail='The actual HTML references uploaded CSS files. This check does not verify every visual or prompt requirement.';style='success';icon='✓';}
  if(blocked){title='Circular plan blocked. Files are unchanged.';detail=blocked.detail;style='blocked';icon='⊘';}
  if(result&&!result.verified&&!blocked){title=visibleChanges.length?'Run ended with an unchecked change.':'No verified edit was produced.';detail=runMode==='local'?'Review the decision and tool trace. The local rule needs one missing link and one available CSS file.':'The live agent did not complete an edit with passing local-link checks. Review its recorded tool results.';style='pending';icon='!';}
  if(lastFailure&&!result){title=lastFailure.title||'Action failed';detail=lastFailure.detail||lastFailure.data?.error||'Inspect the recorded error before continuing.';style='blocked';icon='!';}
  $('result').className='result-banner'+(style?' '+style:'');$('resultIcon').textContent=icon;$('resultTitle').textContent=title;$('resultDetail').textContent=detail;
}

function renderTimeline(){
  const timeline=$('timeline'),scroll=timeline.scrollLeft;let previousGroup='';const stages=[];
  for(let i=0;i<events.length;i++){
    const e=events[i];
    if(e.kind==='algorithm'){
      if(e.data.groupId!==previousGroup){stages.push({index:i,end:i,label:e.data.algorithm,sub:e.data.tool,kind:'algorithm',group:e.data.groupId});previousGroup=e.data.groupId;}
      else stages[stages.length-1].end=i;
    }else if(['read','edit','check','blocked','done','error'].includes(e.kind)){stages.push({index:i,end:i,label:e.kind==='done'?'Result':e.kind,sub:e.data?.file||'',kind:e.kind});previousGroup='';}
  }
  timeline.innerHTML=stages.map(stage=>`<button type="button" data-frame="${stage.index}" data-kind="${esc(stage.kind)}" class="${cursor>=stage.index&&cursor<=stage.end?'active':cursor>stage.end?'consumed':''}" aria-label="Jump to ${esc(stage.label+' '+stage.sub)} at event ${stage.index+1}">${esc(stage.label)}${stage.sub?' <span>· '+esc(stage.sub)+'</span>':''}</button>`).join('');
  timeline.scrollLeft=scroll;
  $('timelineHint').textContent=events.length?'Click a recorded stage. Scrub to inspect any event.':'Recorded stages appear as the agent runs.';
  const logs=[];for(let i=0;i<=cursor;i++)if(!['algorithm','bst'].includes(events[i].kind))logs.push({event:events[i],index:i});
  $('journalCount').textContent=String(logs.length);
  $('actions').innerHTML=logs.map(({event,index})=>`<li><span class="log-index">${String(index+1).padStart(2,'0')}</span><button type="button" data-frame="${index}" class="${index===cursor?'current':''}">${esc(event.title||event.kind)}</button></li>`).join('');
}
function ingest(event,run){
  if(run!==generation||!event||typeof event.kind!=='string')return;
  events.push(event);
  // A live stream can append while paused. It never changes the visible cursor.
  controls();renderTimeline();
}
function localBatch(){
  if(!local||sourceDone)return;
  try{if(local.step())sourceDone=true;}
  catch(error){events.push({kind:'error',title:'Local agent failed',detail:error.message,data:{}});sourceDone=true;local=null;}
}
function advance(allowNew=true){
  if(replayLimit!==null&&cursor>=replayLimit)return false;
  if(cursor===events.length-1&&!sourceDone&&runMode==='local'&&allowNew)localBatch();
  if(cursor<events.length-1){cursor++;render();return true;}
  controls();return false;
}
function pausePlayback(){playing=false;clearTimeout(timer);timer=null;controls();}
function schedule(){
  clearTimeout(timer);
  if(!playing)return;
  const run=generation;
  timer=setTimeout(()=>{
    if(run!==generation||!playing)return;
    const advanced=advance(replayLimit===null);
    if((replayLimit!==null&&cursor>=replayLimit)||(sourceDone&&cursor>=events.length-1)){pausePlayback();return;}
    if(!advanced&&!liveStreaming&&runMode==='live'){pausePlayback();return;}
    schedule();
  },Number($('speed').value));
}
function validateStart(){
  if($('mode').value!=='live')return true;
  const token=$('token').value.trim(),goal=$('goal').value.trim();
  if(!liveConfigured||!token||token.startsWith('sk-')||!goal){
    statusOverride=!liveConfigured?'Live mode needs a server OpenAI key and presenter passphrase. Local rules work now.':'Enter a task and the separate presenter passphrase. Do not put an API key in this page.';
    controls();return false;
  }
  return true;
}
function begin(auto){
  if(!validateStart())return false;
  const mode=$('mode').value,goal=$('goal').value.trim(),token=$('token').value.trim(),scenario=$('scenario').value;
  resetRecording();started=true;runMode=mode;const run=generation;
  if(mode==='local')local=createLocalProjectAgent(original,event=>ingest(event,run),{scenario:scenario==='cycle'?'cycle':'repair'});
  else{liveStreaming=true;controller=new AbortController();void streamLive(run,token,goal,controller.signal);}
  playing=auto;render();
  if(auto){advance();schedule();}return true;
}
async function streamLive(run,token,goal,signal){
  try{
    const response=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json','x-demo-token':token},body:JSON.stringify({projectFiles:original,prompt:goal}),signal});
    if(run!==generation)return;
    if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'HTTP '+response.status);
    if(!response.body)throw Error('The server did not return an event stream.');
    const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
    while(run===generation){
      const {done,value}=await reader.read();if(run!==generation)return;
      buffer+=decoder.decode(value||new Uint8Array(),{stream:!done});
      const lines=buffer.split('\n');buffer=lines.pop();
      if(done&&buffer.trim()){lines.push(buffer);buffer='';}
      for(const line of lines)if(line.trim())ingest(JSON.parse(line),run);
      if(done)break;
    }
    if(run===generation&&!events.some(e=>e.kind==='done'))throw Error('The stream ended without a completion result.');
  }catch(error){
    if(run===generation&&error.name!=='AbortError')ingest({kind:'error',title:'Live run failed',detail:error.message,data:{}},run);
  }finally{
    if(run===generation){sourceDone=true;liveStreaming=false;controller=null;controls();if(playing)schedule();}
  }
}
function jump(index){pausePlayback();replayLimit=null;cursor=Math.max(-1,Math.min(index,events.length-1));render();}
function step(){
  pausePlayback();replayLimit=null;statusOverride='';
  if(!started&&!begin(false))return;
  advance();
}
function togglePlay(){
  if(playing){pausePlayback();return;}
  if(!started){begin(true);return;}
  replayLimit=null;statusOverride='';playing=true;advance();schedule();controls();
}

$('controls').addEventListener('submit',event=>{event.preventDefault();begin(true);});
$('play').addEventListener('click',togglePlay);
$('step').addEventListener('click',step);
$('back').addEventListener('click',()=>jump(cursor-1));
$('replay').addEventListener('click',()=>{if(!events.length)return;pausePlayback();cursor=-1;replayLimit=events.length-1;playing=true;render();advance(false);schedule();});
$('speed').addEventListener('change',()=>{if(playing)schedule();});
$('scrubber').addEventListener('input',()=>jump(Number($('scrubber').value)-1));
$('timeline').addEventListener('click',event=>{const button=event.target.closest('button[data-frame]');if(button)jump(Number(button.dataset.frame));});
$('actions').addEventListener('click',event=>{const button=event.target.closest('button[data-frame]');if(button)jump(Number(button.dataset.frame));});
$('shortcuts').addEventListener('click',event=>{
  const button=event.target.closest('button[data-algorithm]');if(!button||button.disabled)return;
  const algorithm=button.dataset.algorithm,index=events.findIndex(e=>algorithm==='edit'?e.kind==='edit':e.kind==='algorithm'&&e.data.algorithm===algorithm);
  if(index>=0)jump(index);
});
$('stop').addEventListener('click',()=>{cancelSource();sourceDone=true;stopped=true;statusOverride='';controls();});
$('sample').addEventListener('click',loadPreset);
$('scenario').addEventListener('change',loadPreset);
$('mode').addEventListener('change',()=>{
  if($('mode').value==='live'&&$('scenario').value==='cycle'){
    $('scenario').value='repair';$('scenarioNote').textContent='The circular-plan preset uses local rules. This live task will request a normal repair.';
  }
  resetRecording();syncMode();render();
  if($('mode').value==='live'){
    statusOverride=liveConfigured?'Live mode sends files the agent reads to OpenAI. The presenter passphrase unlocks the server key.':'Live mode is not configured. The server needs its OpenAI key and presenter passphrase; Local rules work without them.';controls();
  }
});
$('upload').addEventListener('change',async()=>{
  const files=[...$('upload').files];if(!files.length)return;
  cancelSource();sourceDone=true;stopped=true;const request=generation;
  statusOverride='Reading the selected files…';controls();
  try{
    if(files.reduce((bytes,file)=>bytes+file.size,0)>10000)throw Error('Choose an HTML/CSS project 10 KB or smaller.');
    if(new Set(files.map(file=>file.name)).size!==files.length)throw Error('Filenames must be unique.');
    const pairs=await Promise.all(files.map(async file=>[file.name,await file.text()]));
    if(request!==generation)return;
    const uploaded=cleanProject(Object.fromEntries(pairs));
    loadProject(uploaded,'custom');
  }catch(error){if(request===generation){statusOverride='Upload rejected: '+error.message+' Previous project retained.';controls();}}
});
$('readFile').addEventListener('change',()=>{selectedRead=$('readFile').value;const read=visibleReads.find(r=>r.file===selectedRead);$('readCode').textContent=read?.content||'';$('readCaption').textContent=read?`Actual read result · ${read.file} · event ${read.event+1}`:'';});
$('changedFile').addEventListener('change',()=>{selectedDiff=$('changedFile').value;renderChanges(latestCheck?.passed&&latestCheck.revision===visibleRevision,true);});
$('benchmark').addEventListener('click',()=>{
  $('benchmark').disabled=true;$('benchmark').textContent='Measuring…';
  setTimeout(()=>{
    try{
      const rows=measureBFS();
      $('benchmarkOutput').innerHTML='<table class="benchmark-table"><thead><tr><th>V</th><th>E</th><th>Edge checks</th><th>Visited</th><th>µs / run</th></tr></thead><tbody>'+rows.map(row=>`<tr><td>${row.vertices}</td><td>${row.edges}</td><td>${row.edgeChecks}</td><td>${row.visited}</td><td>${row.microseconds.toFixed(2)}</td></tr>`).join('')+'</tbody></table><p class="fine-print">'+rows[0].repetitions+' timed repetitions per size. Each chain visits V vertices and checks E edges.</p>';
    }catch(error){$('benchmarkOutput').textContent='Measurement failed: '+error.message;}
    $('benchmark').disabled=false;$('benchmark').textContent='Measure again';
  },20);
});
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.target.closest('input,textarea,select,button,a,summary,[contenteditable="true"]'))return;
  if(event.code==='Space'){event.preventDefault();if(!$('play').disabled)togglePlay();}
  if(event.key==='ArrowRight'){event.preventDefault();if(!$('step').disabled)step();}
  if(event.key==='ArrowLeft'){event.preventDefault();if(!$('back').disabled)jump(cursor-1);}
});

$('goal').value=PROJECT_GOAL;syncMode();loadProject(SAMPLE,'repair');
if(offline)$('mode').querySelector('[value="live"]').disabled=true;
else fetch('/api/config',{cache:'no-store'}).then(response=>response.ok?response.json():{}).then(data=>{liveConfigured=Boolean(data.liveAvailable);}).catch(()=>{});
