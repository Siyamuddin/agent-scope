import {SAMPLE,PROJECT_GOAL,cleanProject,stylesheets,localPath,createLocalProjectAgent} from './project-core.mjs';
import {renderAlgorithm} from './project-trace.mjs';
import {measureBFS} from './project-benchmark.mjs';

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const offline=Boolean(globalThis.AGENTSCOPE_OFFLINE);
const entry=files=>files['index.html']!==undefined?'index.html':Object.keys(files).find(f=>/\.html$/i.test(f));
const wideLayout=matchMedia('(min-width: 1024px)');
const compactDiagram=matchMedia('(max-width: 640px)');
const viewTabs=[...$('views').querySelectorAll('[data-view]')];
const previewButtons=[...$('previewViews').querySelectorAll('[data-preview]')];
const scenarioNotes={
  repair:'Campus Coffee has a broken stylesheet link.',
  cycle:'The plan makes Read depend on Check.',
  missing:'The project contains only its HTML file.'
};
let original=cleanProject(SAMPLE),working={...original},events=[],cursor=-1,generation=0;
let local=null,controller=null,timer=null,playing=false,started=false,sourceDone=false,stopped=false,liveStreaming=false;
let runMode='local',replayLimit=null,liveConfigured=null,selectedRead='',selectedDiff='',afterDocument='';
let visibleReads=[],visibleChanges=[],latestCheck=null,visibleRevision=0;
let selectedView='trace';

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

function showView(){
  const wide=wideLayout.matches;
  const view=wide&&selectedView==='trace'?'preview':selectedView;
  const trace=$('trace');
  for(const tab of viewTabs){
    const active=tab.dataset.view===view;
    tab.hidden=wide&&tab.dataset.view==='trace';
    tab.setAttribute('aria-selected',String(active));
    tab.tabIndex=active?0:-1;
    $(tab.getAttribute('aria-controls')).hidden=!active&&!(wide&&tab.dataset.view==='trace');
  }
  if(wide){
    trace.removeAttribute('role');
    trace.removeAttribute('tabindex');
    trace.setAttribute('aria-labelledby','algorithmTitle');
  }else{
    trace.setAttribute('role','tabpanel');
    trace.tabIndex=0;
    trace.setAttribute('aria-labelledby','tabTrace');
  }
  $('projectPanel').hidden=view==='trace';
}

function showPreview(revision){
  for(const button of previewButtons){
    const active=button.dataset.preview===revision;
    button.setAttribute('aria-pressed',String(active));
    $(button.dataset.preview).hidden=!active;
  }
}

function setupMessage(message='',error=false){
  const output=$('setupMessage');
  output.textContent=message;
  output.hidden=!message;
  output.toggleAttribute('data-error',error);
}

function cancelSource(){
  generation++;
  clearTimeout(timer);timer=null;playing=false;replayLimit=null;
  controller?.abort();controller=null;local=null;liveStreaming=false;
}
function resetRecording(){
  cancelSource();events=[];cursor=-1;started=false;sourceDone=false;stopped=false;
  setupMessage();selectedRead='';selectedDiff='';runMode=$('mode').value;
}
function loadProject(raw,preset='custom'){
  const safe=cleanProject(raw);
  resetRecording();original=safe;working={...original};afterDocument='';
  $('scenario').value=preset;
  $('scenario').querySelector('[value="custom"]').hidden=preset!=='custom';
  $('before').srcdoc=preview(original);
  $('projectFiles').innerHTML=Object.keys(original).map(name=>'<li>'+esc(name)+'</li>').join('');
  $('scenarioNote').textContent=scenarioNotes[preset]||'';
  showPreview('after');
  render();
}
function loadPreset(){
  const preset=$('scenario').value==='custom'?'repair':$('scenario').value;
  $('mode').value='local';$('upload').value='';$('goal').value=PROJECT_GOAL;
  syncMode();loadProject(preset==='missing'?{'index.html':SAMPLE['index.html']}:SAMPLE,preset);
}
function syncMode(){
  const live=$('mode').value==='live';
  $('liveFields').hidden=!live;
  const hint=$('liveHint');
  hint.toggleAttribute('data-unavailable',liveConfigured===false);
  hint.textContent=liveConfigured===null
    ?'Checking live availability…'
    :liveConfigured?'OpenAI receives the files the agent reads.':'Live OpenAI requires a server API key and presenter passphrase.';
}

function statusText(){
  if(playing&&replayLimit!==null)return 'Replaying';
  if(stopped)return 'Stopped';
  if(!started)return 'Ready';
  if(cursor===events.length-1&&sourceDone)return 'Complete';
  if(liveStreaming&&!playing)return 'Paused · server active';
  if(liveStreaming&&!events.length)return 'Waiting for events';
  return playing?'Playing':'Paused';
}
function controls(){
  const atEnd=cursor>=events.length-1;
  const active=started&&!sourceDone&&!stopped;
  const returnFocus=!active&&document.activeElement===$('stop');
  $('back').disabled=cursor<0;
  $('step').disabled=started&&sourceDone&&atEnd;
  $('play').disabled=started&&sourceDone&&atEnd;
  $('replay').disabled=events.length===0;
  $('run').disabled=active;
  $('run').hidden=active;
  $('run').textContent=started?'Run again':'Run agent';
  $('stop').hidden=!active;
  if(returnFocus)$('run').focus({preventScroll:true});
  $('goal').disabled=active;
  $('token').disabled=active;
  $('play').textContent=playing?'Pause':'Play';
  $('eventCount').textContent=events.length?`${cursor+1} / ${events.length}${!sourceDone?' +':''} events`:'0 events';
  const status=statusText();
  if($('status').textContent!==status)$('status').textContent=status;
  $('scrubber').max=String(events.length);$('scrubber').value=String(cursor+1);$('scrubber').disabled=!events.length;
  $('scrubber').setAttribute('aria-valuetext',cursor<0?'Before first event':`Event ${cursor+1} of ${events.length}`);
}

// Event history is append-only. Rewinding projects its prefix; no tool is rerun.
function projectVisiblePrefix(){
  working={...original};visibleReads=[];visibleRevision=0;latestCheck=null;
  let frame=null,result=null,blocked=null,lastFailure=null;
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
      working[data.file]=data.after;visibleRevision=data.revision;
    }
    if(event.kind==='check')latestCheck=data;
    if(event.kind==='blocked')blocked=event;
    if(event.kind==='rejected'||event.kind==='error')lastFailure=event;
    if(event.kind==='done')result=data;
  }
  visibleChanges=Object.keys(original).filter(file=>working[file]!==original[file]);
  return {frame,result,blocked,lastFailure};
}
function render(){
  const current=events[cursor]||null;
  const projected=projectVisiblePrefix();
  renderAlgorithm(projected.frame,current,compactDiagram.matches);
  const nextPreview=preview(working);
  if(nextPreview!==afterDocument){$('after').srcdoc=nextPreview;afterDocument=nextPreview;}
  const check=latestCheck?.revision===visibleRevision?latestCheck:null;
  renderSource();renderChanges();renderResult(projected,check);renderTimeline();controls();
}
function populateSelect(id,items,selected){
  const select=$(id);
  const desired=items.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join('');
  if(select.innerHTML!==desired)select.innerHTML=desired;
  select.disabled=!items.length;
  if(items.length)select.value=selected;
}
function renderSource(keepSelection=false){
  const current=events[cursor];
  if(!keepSelection&&current?.kind==='read')selectedRead=current.data.file;
  if(!visibleReads.some(r=>r.file===selectedRead))selectedRead=visibleReads.at(-1)?.file||'';
  populateSelect('readFile',visibleReads.map(r=>r.file),selectedRead);
  const read=visibleReads.find(r=>r.file===selectedRead);
  $('sourceOptions').hidden=!read;
  $('readCode').hidden=!read;
  $('readCode').textContent=read?.content??'';
  $('readCaption').textContent=read?`Opened at event ${read.event+1}`:'Source appears after a read event.';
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
  const contextStart=Math.max(0,start-2);
  const renderLine=(content,index,kind='context')=>{
    const sign=kind==='added'?'+':kind==='removed'?'−':' ';
    const label=kind==='context'?'':`<span class="sr-only">${kind} line</span>`;
    return `<div class="code-line ${kind}">${label}<span class="line-number">${index+1}</span><span class="sign" aria-hidden="true">${sign}</span><code>${content||' '}</code></div>`;
  };
  const lines=[
    ...oldLines.slice(contextStart,start).map((line,index)=>renderLine(esc(line),contextStart+index)),
    ...oldLines.slice(start,oldEnd).map((line,index)=>renderLine(single?.[0]??esc(line),start+index,'removed')),
    ...newLines.slice(start,newEnd).map((line,index)=>renderLine(single?.[1]??esc(line),start+index,'added')),
    ...newLines.slice(newEnd,newEnd+2).map((line,index)=>renderLine(esc(line),newEnd+index))
  ];
  return {html:'<div class="diff-lines">'+lines.join('')+'</div>',removed:oldEnd-start,added:newEnd-start};
}
function renderChanges(keepSelection=false){
  if(!keepSelection&&events[cursor]?.kind==='edit')selectedDiff=events[cursor].data.file;
  if(!visibleChanges.includes(selectedDiff))selectedDiff=visibleChanges.at(-1)||'';
  populateSelect('changedFile',visibleChanges,selectedDiff);
  $('patchOptions').hidden=visibleChanges.length<2;
  $('diff').hidden=!selectedDiff;
  $('download').hidden=!selectedDiff;
  if(selectedDiff){
    const diff=sourceDiff(original[selectedDiff],working[selectedDiff]);
    if($('diff').innerHTML!==diff.html)$('diff').innerHTML=diff.html;
    const filename=visibleChanges.length===1?selectedDiff+' · ':'';
    $('diffCaption').textContent=`${filename}${diff.removed} removed · ${diff.added} added`;
    $('download').setAttribute('aria-label','Download '+selectedDiff);
  }else{
    $('diff').replaceChildren();
    $('diffCaption').textContent='No patch at this event.';
  }
}
function download(file,content){
  const url=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=file;document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function renderResult({result,blocked,lastFailure},check){
  let title='',detail='',state='';
  if(blocked){
    title='Circular plan blocked';
    detail=blocked.data?.groups?.map(group=>group.join(', ')).join(' · ')||blocked.detail;
    state='error';
  }else if(check?.passed){
    title='Local stylesheet links resolve';
    state='success';
  }else if(lastFailure){
    title=lastFailure.title||'Action failed';
    detail=lastFailure.detail||lastFailure.data?.error||'';
    state='error';
  }else if(check){
    const missing=check.checks.filter(link=>!link.passed).map(link=>link.link);
    title='Stylesheet check failed';
    detail=missing.length?`${missing.join(', ')} still need uploaded CSS.`:'The entry page needs a stylesheet link.';
    state='error';
  }else if(result){
    const missingCSS=runMode==='local'&&!Object.keys(original).some(file=>/\.css$/i.test(file));
    title=visibleChanges.length?'Run ended with an unchecked patch':missingCSS?'No replacement stylesheet':'No edit produced';
    detail=missingCSS?'Upload a CSS file to repair the link.':runMode==='local'?'The local rule needs one broken link and one uploaded stylesheet.':'See the tool log for details.';
    state='pending';
  }else if(visibleChanges.length){
    title='Patch available';
    detail='Stylesheet check pending.';
    state='pending';
  }
  $('result').hidden=!title;
  $('result').dataset.state=state;
  if($('resultTitle').textContent!==title)$('resultTitle').textContent=title;
  if($('resultDetail').textContent!==detail)$('resultDetail').textContent=detail;
}

const stageLabels={read:'Read',edit:'Edit',check:'Check',blocked:'Blocked',done:'Result',error:'Error',rejected:'Rejected'};

function renderJumpList(list,markup){
  const focusedFrame=list.contains(document.activeElement)?document.activeElement.dataset.frame:null;
  const scroll=list.scrollLeft;
  list.innerHTML=markup;
  list.scrollLeft=scroll;
  if(focusedFrame)list.querySelector(`[data-frame="${focusedFrame}"]`)?.focus({preventScroll:true});
}

function renderTimeline(){
  let previousGroup='';
  const stages=[];
  for(let i=0;i<events.length;i++){
    const e=events[i];
    if(e.kind==='algorithm'){
      if(e.data.groupId!==previousGroup){
        const label=e.data.algorithm==='TOPO'?'Topological sort':e.data.algorithm;
        stages.push({index:i,end:i,label,sub:e.data.tool,kind:'algorithm'});
        previousGroup=e.data.groupId;
      }else{
        stages.at(-1).end=i;
      }
    }else if(Object.hasOwn(stageLabels,e.kind)){
      stages.push({index:i,end:i,label:stageLabels[e.kind],sub:e.data?.file||'',kind:e.kind});
      previousGroup='';
    }
  }
  $('recording').hidden=!events.length;
  const timeline=$('timeline');
  const lastStage=timeline.querySelector('[aria-current]')?.dataset.frame;
  renderJumpList(timeline,stages.map(stage=>{
    const current=cursor>=stage.index&&cursor<=stage.end?' aria-current="step"':'';
    return `<button type="button" data-frame="${stage.index}" data-kind="${esc(stage.kind)}"${current} aria-label="Jump to ${esc([stage.label,stage.sub].filter(Boolean).join(' '))}, event ${stage.index+1}">${esc(stage.label)}${stage.sub?' <span>· '+esc(stage.sub)+'</span>':''}</button>`;
  }).join(''));
  const activeStage=timeline.querySelector('[aria-current]');
  if(activeStage&&activeStage.dataset.frame!==lastStage&&!timeline.contains(document.activeElement)){
    const left=activeStage.offsetLeft;
    const right=left+activeStage.offsetWidth;
    if(left<timeline.scrollLeft)timeline.scrollLeft=left-4;
    else if(right>timeline.scrollLeft+timeline.clientWidth)timeline.scrollLeft=right-timeline.clientWidth+4;
  }
  const logs=[];
  for(let i=0;i<=cursor;i++){
    if(!['algorithm','bst'].includes(events[i].kind))logs.push({event:events[i],index:i});
  }
  $('journalCount').textContent=logs.length?String(logs.length):'';
  $('journalEmpty').hidden=Boolean(logs.length);
  renderJumpList($('actions'),logs.map(({event,index})=>{
    const current=index===cursor?' aria-current="step"':'';
    return `<li value="${index+1}"><button type="button" data-frame="${index}"${current}>${esc(event.title||event.kind)}</button></li>`;
  }).join(''));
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
  if(liveConfigured!==true)return false;
  const token=$('token').value.trim(),goal=$('goal').value.trim();
  if(!goal){
    setupMessage('Enter a task for the live run.',true);
    $('goal').focus();
    return false;
  }
  if(!token||token.startsWith('sk-')){
    setupMessage('Enter the presenter passphrase. The API key belongs on the server.',true);
    $('token').focus();
    return false;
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
  pausePlayback();replayLimit=null;
  if(!started&&!begin(false))return;
  advance();
}
function togglePlay(){
  if(playing){pausePlayback();return;}
  if(!started){begin(true);return;}
  replayLimit=null;playing=true;advance();schedule();controls();
}

$('controls').addEventListener('submit',event=>{
  event.preventDefault();
  if($('run').disabled)return;
  if(begin(true))$('stop').focus({preventScroll:true});
});
$('views').addEventListener('click',event=>{
  const tab=event.target.closest('[data-view]');
  if(!tab)return;
  selectedView=tab.dataset.view;
  showView();
});
$('views').addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const tabs=viewTabs.filter(tab=>!tab.hidden);
  const index=tabs.indexOf(event.target);
  if(index<0)return;
  event.preventDefault();
  const offset=event.key==='ArrowLeft'?-1:1;
  const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+offset+tabs.length)%tabs.length];
  selectedView=next.dataset.view;
  showView();
  next.focus();
});
wideLayout.addEventListener('change',showView);
compactDiagram.addEventListener('change',()=>{
  renderAlgorithm(projectVisiblePrefix().frame,events[cursor]||null,compactDiagram.matches);
});
$('previewViews').addEventListener('click',event=>{
  const button=event.target.closest('[data-preview]');
  if(button)showPreview(button.dataset.preview);
});
$('play').addEventListener('click',togglePlay);
$('step').addEventListener('click',step);
$('back').addEventListener('click',()=>jump(cursor-1));
$('replay').addEventListener('click',()=>{if(!events.length)return;pausePlayback();cursor=-1;replayLimit=events.length-1;playing=true;render();advance(false);schedule();});
$('speed').addEventListener('change',()=>{if(playing)schedule();});
$('scrubber').addEventListener('input',()=>jump(Number($('scrubber').value)-1));
$('timeline').addEventListener('click',event=>{const button=event.target.closest('button[data-frame]');if(button)jump(Number(button.dataset.frame));});
$('actions').addEventListener('click',event=>{const button=event.target.closest('button[data-frame]');if(button)jump(Number(button.dataset.frame));});
$('stop').addEventListener('click',()=>{
  cancelSource();sourceDone=true;stopped=true;controls();
});
$('scenario').addEventListener('change',loadPreset);
$('mode').addEventListener('change',()=>{
  if($('mode').value==='live'&&$('scenario').value==='cycle'){
    $('scenario').value='repair';
    $('scenarioNote').textContent='Live OpenAI uses the repair sample.';
  }
  resetRecording();syncMode();render();
});
$('upload').addEventListener('change',async event=>{
  const files=[...event.currentTarget.files];
  event.currentTarget.value='';
  if(!files.length)return;
  cancelSource();sourceDone=true;stopped=true;const request=generation;
  setupMessage('Reading selected files…');controls();
  try{
    if(files.reduce((bytes,file)=>bytes+file.size,0)>10000)throw Error('Choose an HTML/CSS project 10 KB or smaller.');
    if(new Set(files.map(file=>file.name)).size!==files.length)throw Error('Filenames must be unique.');
    const pairs=await Promise.all(files.map(async file=>[file.name,await file.text()]));
    if(request!==generation)return;
    const uploaded=cleanProject(Object.fromEntries(pairs));
    loadProject(uploaded,'custom');
  }catch(error){if(request===generation)setupMessage('Upload rejected. '+error.message,true);}
});
$('readFile').addEventListener('change',()=>{
  selectedRead=$('readFile').value;
  renderSource(true);
});
$('changedFile').addEventListener('change',()=>{
  selectedDiff=$('changedFile').value;
  renderChanges(true);
});
$('download').addEventListener('click',()=>{
  if(selectedDiff)download(selectedDiff,working[selectedDiff]);
});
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
  if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.target.closest('input,textarea,select,button,a,summary,[contenteditable="true"],.graph-canvas,pre,.diff-view'))return;
  if(event.code==='Space'){event.preventDefault();if(!$('play').disabled)togglePlay();}
  if(event.key==='ArrowRight'){event.preventDefault();if(!$('step').disabled)step();}
  if(event.key==='ArrowLeft'){event.preventDefault();if(!$('back').disabled)jump(cursor-1);}
});

$('goal').value=PROJECT_GOAL;
showView();
syncMode();
loadProject(SAMPLE,'repair');
if(offline){
  $('mode').querySelector('[value="live"]').disabled=true;
}else{
  fetch('/api/config',{cache:'no-store'})
    .then(response=>response.ok?response.json():{})
    .then(data=>{liveConfigured=Boolean(data.liveAvailable);})
    .catch(()=>{liveConfigured=false;})
    .finally(syncMode);
}
