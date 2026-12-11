// Análisis armónico y descargas. Usa los helpers globales de app.js ($, element, icon, action, notice, playTrack…).
(()=>{
const H={rows:[],byId:new Map(),selected:new Set(),notation:localStorage.getItem('wave_h_notation')||'camelot',compat:null,busy:[],progress:null,lastDownload:[],status:null};
const STORE='wave_h_paths';
const energyLabel=['','Muy baja','Baja','Media','Alta','Máxima'];

// ---------- utilidades ----------
function keyNum(cam){const m=/^(\d{1,2})([AB])$/.exec(cam||'');return m?{n:Number(m[1]),l:m[2]}:null;}
function neighbours(cam){const k=keyNum(cam);if(!k)return new Set();const other=k.l==='A'?'B':'A';return new Set([cam,`${(k.n+10)%12+1}${k.l}`,`${k.n%12+1}${k.l}`,`${k.n}${other}`]);}
function keyRank(cam){const k=keyNum(cam);return k?k.n*2+(k.l==='B'?1:0):999;}
function bpmCompatible(a,b){if(!a||!b)return false;return [1,2,.5].some(f=>Math.abs(a*f-b)/b<=.06);}
function titleOf(row){return row.analysis?.title||row.filename.replace(/\.[^.]+$/,'');}
function artistOf(row){return row.analysis?.artist||'';}
function keyText(a){return a?(H.notation==='camelot'?a.camelot:a.key_std)||'':'';}
function analysed(row){return row.analysis?.status==='OK';}
function save(){try{localStorage.setItem(STORE,JSON.stringify(H.rows.map(row=>row.path).slice(0,5000)));}catch{}}
function badge(){const b=$('harmonic-badge');b.hidden=!H.progress;b.textContent=H.progress?`${H.progress.done}/${H.progress.total}`:'';}

function addRows(rows){
  let added=0;
  for(const row of rows){const old=H.byId.get(row.id);if(old){Object.assign(old,row,{analysis:row.analysis||old.analysis});continue;}H.byId.set(row.id,row);row.order=H.rows.length;H.rows.push(row);added++;}
  save();render();return added;
}
function removeRows(ids){const set=new Set(ids);H.rows=H.rows.filter(row=>!set.has(row.id));for(const id of set){H.byId.delete(id);H.selected.delete(id);}save();render();}

function visible(){
  const q=$('h-search').value.trim().toLowerCase();const mode=$('h-sort').value;
  let rows=H.rows.filter(row=>{
    if(!q)return true;const a=row.analysis||{};
    return [titleOf(row),artistOf(row),a.genre,a.camelot,a.key_std,row.folder,row.filename].some(v=>String(v||'').toLowerCase().includes(q));
  });
  if(H.compat){const keys=neighbours(H.compat.camelot);rows=rows.filter(row=>row.id===H.compat.id||(analysed(row)&&keys.has(row.analysis.camelot)&&(!H.compat.bpm||bpmCompatible(row.analysis.bpm,H.compat.bpm))));}
  const val={title:r=>titleOf(r).toLowerCase(),artist:r=>artistOf(r).toLowerCase(),genre:r=>(r.analysis?.genre||'~').toLowerCase()};
  const num={bpm:r=>r.analysis?.bpm||9999,key:r=>keyRank(r.analysis?.camelot),energy:r=>-(r.analysis?.energy||-1),lufs:r=>-(r.analysis?.lufs||-99)};
  rows.sort((a,b)=>{
    if(H.compat){if(a.id===H.compat.id)return -1;if(b.id===H.compat.id)return 1;}
    if(val[mode])return val[mode](a).localeCompare(val[mode](b),'es')||a.order-b.order;
    if(num[mode])return num[mode](a)-num[mode](b)||a.order-b.order;
    return a.order-b.order;
  });
  return rows;
}

// ---------- reproducción ----------
function pseudoTrack(row){return {id:row.id,name:titleOf(row),artist:artistOf(row),folder:row.folder,url:`wave-audio://harmonic/${row.id}`,relPath:row.path,cloudPath:undefined};}
function play(row){
  if(typeof playTrack!=='function')return;
  if(playing?.source==='harmonic'&&playing.id===row.id){togglePlayback();return;}
  playbackQueue=visible().map(pseudoTrack);playbackSource='harmonic';
  playTrack(playbackQueue.find(t=>t.id===row.id)||pseudoTrack(row),'harmonic',true);
}

// ---------- render ----------
function keyPill(row){
  const a=row.analysis;const k=keyNum(a?.camelot);
  const pill=element('button',keyText(a)||'—',`h-key${k?' k'+k.n:''}`);pill.type='button';
  if(k){pill.title=`${a.camelot} · ${a.key_std} — ver canciones compatibles`;pill.addEventListener('click',event=>{event.stopPropagation();setCompat(row);});}
  else pill.disabled=true;
  pill.addEventListener('dblclick',event=>{event.stopPropagation();if(analysed(row))inlineEdit(pill,row,'camelot',a.camelot);});
  return pill;
}
function energyNode(row){
  const box=element('div',undefined,'h-energy');const level=row.analysis?.energy||0;
  if(!analysed(row)){box.classList.add('empty');}
  box.setAttribute('role','group');box.setAttribute('aria-label',level?`Energía ${level} de 5`:'Energía sin analizar');box.title=level?`Energía ${level} · ${energyLabel[level]}`:'';
  for(let i=1;i<=5;i++){const bar=element('button',undefined,i<=level?`on e${level}`:'');bar.type='button';bar.setAttribute('aria-label',`Energía ${i}`);bar.disabled=!analysed(row);bar.addEventListener('click',event=>{event.stopPropagation();editField(row,'energy',i);});box.append(bar);}
  return box;
}
function statusCell(row){
  if(H.progress?.ids?.has(row.id)&&!row.analysis)return element('span','En cola','h-pending');
  if(!row.analysis)return element('span','Sin analizar','h-pending');
  if(row.analysis.status!=='OK'){const s=element('span','Error','h-error');s.title=row.analysis.error||'';return s;}
  return null;
}
function inlineEdit(node,row,field,value){
  const input=element('input');input.value=value??'';input.className='h-inline';input.setAttribute('aria-label','Corregir '+field);
  if(field==='camelot')input.placeholder='8A';if(field==='bpm')input.inputMode='decimal';
  let done=false;const finish=commit=>{if(done)return;done=true;if(commit&&input.value.trim()!==String(value??''))editField(row,field,input.value.trim());else render();};
  input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();finish(true);}if(event.key==='Escape'){event.preventDefault();finish(false);}event.stopPropagation();});
  input.addEventListener('blur',()=>finish(true));input.addEventListener('click',event=>event.stopPropagation());
  node.replaceWith(input);input.focus();input.select();
}
async function editField(row,field,value){
  try{row.analysis=await window.wave.harmonicEdit(row.id,field,value);notice('','','h-notice');}
  catch(error){notice(error,'error','h-notice');}
  render();
}
function renderRow(row){
  const a=row.analysis||{};const tr=element('tr');tr.dataset.id=row.id;
  if(H.selected.has(row.id))tr.classList.add('selected');
  if(playing?.source==='harmonic'&&playing.id===row.id)tr.classList.add('playing');
  if(H.compat?.id===row.id)tr.classList.add('h-anchor');
  const check=element('input');check.type='checkbox';check.checked=H.selected.has(row.id);check.setAttribute('aria-label',`Seleccionar ${titleOf(row)}`);
  check.addEventListener('click',event=>{event.stopPropagation();check.checked?H.selected.add(row.id):H.selected.delete(row.id);renderSelection();tr.classList.toggle('selected',check.checked);});
  const tdCheck=element('td',undefined,'check-col');tdCheck.append(check);
  const song=element('td',undefined,'h-song');const playBtn=element('button',undefined,'h-play icon-button');playBtn.type='button';
  const isPlaying=playing?.source==='harmonic'&&playing.id===row.id&&!audio.paused;playBtn.append(icon(isPlaying?'pause':'play'));playBtn.setAttribute('aria-label',isPlaying?'Pausar':'Reproducir');
  playBtn.addEventListener('click',event=>{event.stopPropagation();play(row);});
  const text=element('div',undefined,'h-song-text');text.append(element('strong',titleOf(row)),element('span',[artistOf(row),row.folder].filter(Boolean).join(' · ')));
  song.append(playBtn,text);
  const waveCell=element('td',undefined,'h-wave-col');const canvas=element('canvas',undefined,'h-wave');canvas.setAttribute('aria-hidden','true');waveCell.append(canvas);
  const wave=(a.wave?.v===2&&a.wave)||waveCache.get(row.id);
  if(wave){requestAnimationFrame(()=>drawRowWave(row,canvas,wave));canvas.title='Clic para reproducir desde ese punto';
    canvas.addEventListener('click',event=>{event.stopPropagation();const r=canvas.getBoundingClientRect(),f=Math.min(1,Math.max(0,(event.clientX-r.left)/r.width));const seek=()=>{if(Number.isFinite(audio.duration))audio.currentTime=f*audio.duration;};if(playing?.source==='harmonic'&&playing.id===row.id){seek();if(audio.paused)audio.play();}else{play(row);audio.addEventListener('loadedmetadata',seek,{once:true});}});}
  else if(analysed(row))requestWave(row);
  const bpm=element('td',undefined,'h-num h-bpm');const bpmText=element('span',a.bpm?(Math.round(a.bpm*10)/10).toString():'—');bpm.append(bpmText);
  bpm.addEventListener('dblclick',()=>{if(analysed(row))inlineEdit(bpmText,row,'bpm',a.bpm);});
  if(H.compat&&row.id!==H.compat.id&&a.bpm&&H.compat.bpm){const diff=(a.bpm-H.compat.bpm)/H.compat.bpm*100;if(Math.abs(diff)>=.5)bpm.append(element('small',`${diff>0?'+':''}${diff.toFixed(1)}%`));}
  const key=element('td',undefined,'h-num');key.append(keyPill(row));
  const energy=element('td');const status=statusCell(row);energy.append(status||energyNode(row));
  const genre=element('td',undefined,'h-genre');const genreText=element('span',a.genre||'—');genre.append(genreText);genre.addEventListener('dblclick',()=>{if(analysed(row))inlineEdit(genreText,row,'genre',a.genre);});
  const lufs=element('td',a.lufs?a.lufs.toFixed(1):'—','h-num h-lufs');
  const actions=element('td',undefined,'actions-col');actions.append(iconAction('finder','Mostrar en Finder',event=>{event.stopPropagation();window.wave.harmonicReveal(row.id).catch(error=>notice(error,'error','h-notice'));}),iconAction('close','Quitar de la lista',event=>{event.stopPropagation();removeRows([row.id]);}));
  tr.append(tdCheck,song,waveCell,bpm,key,energy,genre,lufs,actions);
  tr.addEventListener('dblclick',event=>{if(event.target.closest('td.h-bpm,td.h-genre,.h-key,input'))return;play(row);});
  return tr;
}
const hRows=new VirtualRows({body:$('h-list'),columns:9,keyOf:row=>row.id,renderRow});
// Ondas de 3 bandas en miniatura: las de análisis nuevos vienen con el resultado; las que faltan se piden de una en una.
const waveCache=new Map(),waveQueue=[],waveAsked=new Set();let waveBusy=false;
function drawRowWave(row,canvas,wave){if(!window.waveDraw||!canvas.isConnected)return;const live=playing?.source==='harmonic'&&playing.id===row.id&&Number.isFinite(audio.duration);window.waveDraw.drawWave(canvas,wave,{progress:live?audio.currentTime/audio.duration:null});}
function requestWave(row){if(waveAsked.has(row.id))return;waveAsked.add(row.id);waveQueue.push(row);pumpWaves();}
async function pumpWaves(){if(waveBusy)return;waveBusy=true;while(waveQueue.length){const row=waveQueue.shift();if(!H.byId.has(row.id))continue;try{const wave=await window.wave.trackWave('harmonic',row.id);waveCache.set(row.id,wave);hRows.refresh([row.id]);}catch{}}waveBusy=false;}
audio.addEventListener('timeupdate',()=>{if(playing?.source!=='harmonic'||$('harmonic').hidden)return;const row=H.byId.get(playing.id);const canvas=document.querySelector(`#h-list tr[data-id="${CSS.escape(playing.id)}"] canvas.h-wave`);const wave=row&&((row.analysis?.wave?.v===2&&row.analysis.wave)||waveCache.get(row.id));if(canvas&&wave)drawRowWave(row,canvas,wave);});
function renderStats(){
  const ok=H.rows.filter(analysed);const box=$('h-stats');box.replaceChildren();
  if(!H.rows.length)return;
  const stat=(label,value)=>{const s=element('div',undefined,'h-stat');s.append(element('span',label,'section-label'),element('strong',value));box.append(s);};
  stat('Analizadas',`${ok.length} / ${H.rows.length}`);
  if(ok.length){
    const bpms=ok.map(r=>r.analysis.bpm).filter(Boolean).sort((a,b)=>a-b);
    if(bpms.length)stat('BPM',bpms[0]===bpms.at(-1)?`${Math.round(bpms[0])}`:`${Math.round(bpms[0])}–${Math.round(bpms.at(-1))}`);
    stat('Energía media',(ok.reduce((s,r)=>s+(r.analysis.energy||0),0)/ok.length).toFixed(1));
    const counts={};for(const r of ok){const k=r.analysis.camelot;if(k)counts[k]=(counts[k]||0)+1;}
    const top=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,3);
    if(top.length){const s=element('div',undefined,'h-stat h-stat-keys');s.append(element('span','Tonos frecuentes','section-label'));const list=element('div');for(const [k,n] of top){const p=element('span',`${H.notation==='camelot'?k:ok.find(r=>r.analysis.camelot===k).analysis.key_std} · ${n}`,`h-key small k${keyNum(k).n}`);list.append(p);}s.append(list);box.append(s);}
    const genres={};for(const r of ok){const g=r.analysis.genre;if(g)genres[g]=(genres[g]||0)+1;}
    const g=Object.entries(genres).sort((a,b)=>b[1]-a[1])[0];if(g)stat('Género principal',g[0]);
  }
}
function renderSelection(){
  const n=H.selected.size;$('h-selection').textContent=n?`${n} seleccionada${n===1?'':'s'}`:'';
  $('h-remove').disabled=$('h-deselect').disabled=!n;$('h-reanalyze').disabled=!n||H.busy.includes('analyze');
  const rows=visible();$('h-select-all').checked=rows.length>0&&rows.every(r=>H.selected.has(r.id));
  const pending=H.rows.filter(r=>!analysed(r)).length;const busy=H.busy.includes('analyze');
  const targetSel=n?[...H.selected].map(id=>H.byId.get(id)).filter(r=>r&&!analysed(r)).length:0;
  $('h-analyze').disabled=busy||!H.rows.length||(!pending&&!n);
  $('h-analyze').textContent=busy?'Analizando…':n&&targetSel?`Analizar selección (${targetSel})`:pending?`Analizar ${pending} ${pending===1?'canción':'canciones'}`:'Todo analizado';
  const exportable=(n?[...H.selected].map(id=>H.byId.get(id)):H.rows).filter(r=>r&&analysed(r)).length;
  $('h-export-open').disabled=busy||!exportable;$('h-export-run').disabled=busy||!exportable;$('h-export-scope').textContent=exportable?`${exportable} ${exportable===1?'canción':'canciones'} ${n?'seleccionadas':'analizadas'}`:'Analiza canciones para poder exportarlas.';
}
function render(){
  const rows=visible();hRows.setItems(rows);
  $('h-empty').hidden=H.rows.length>0;$('h-table-wrap').hidden=!H.rows.length;$('h-clear').hidden=!H.rows.length;
  $('h-count').textContent=H.compat?`${rows.length-1} compatibles`:rows.length===H.rows.length?countText(rows.length):`${rows.length} de ${countText(H.rows.length)}`;
  $('h-compat').hidden=!H.compat;
  if(H.compat){const a=H.compat;$('h-compat-text').textContent=`Mezclan con ${a.title} · ${H.notation==='camelot'?a.camelot:a.key_std}${a.bpm?` · ${Math.round(a.bpm)} BPM ±6 %`:''}`;}
  for(const id of ['h-camelot','h-standard']){const on=(id==='h-camelot')===(H.notation==='camelot');$(id).classList.toggle('active',on);$(id).setAttribute('aria-pressed',String(on));}
  renderStats();renderSelection();badge();renderDownloadResults();
}
function setCompat(row){if(H.compat?.id===row.id){H.compat=null;}else H.compat={id:row.id,camelot:row.analysis.camelot,key_std:row.analysis.key_std,bpm:row.analysis.bpm,title:titleOf(row)};render();}

// Repintados agrupados: como mucho uno por fotograma aunque lleguen muchos eventos.
let renderQueued=false,summaryQueued=false;
function scheduleRender(){if(renderQueued)return;renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;render();});}
function scheduleSummary(){if(summaryQueued)return;summaryQueued=true;setTimeout(()=>{summaryQueued=false;renderStats();renderSelection();renderDownloadResults();badge();},250);}

// ---------- análisis ----------
async function analyze(ids,force=false){
  if(!ids.length)return;
  notice('','','h-notice');
  try{
    const result=await window.wave.harmonicAnalyze(ids,force);
    if(!result.total)notice('Estas canciones ya estaban analizadas.','success','h-notice');
    else if(result.cancelled)notice(`Análisis detenido. ${result.analyzed} de ${result.total} canciones completadas.`,'loading','h-notice');
    else notice(`${result.analyzed-result.errors} ${result.analyzed-result.errors===1?'canción analizada':'canciones analizadas'}${result.errors?` · ${result.errors} con error (pasa el ratón por «Error» para ver el motivo)`:''}.`,result.errors?'error':'success','h-notice');
  }catch(error){notice(error,'error','h-notice');}
  finally{H.progress=null;$('h-progress').hidden=true;render();}
}
function setProgress(label,done,total){
  $('h-progress').hidden=false;$('h-progress-label').textContent=label;$('h-progress-count').textContent=`${done} / ${total}`;
  $('h-bar-fill').style.setProperty('--p',total?done/total:0);badge();
}
window.wave.onHarmonic(event=>{
  if(event.type==='start'){H.progress={done:0,total:event.total,ids:new Set(event.ids)};setProgress('Analizando canciones…',0,event.total);render();}
  else if(event.type==='track'){
    const row=H.byId.get(event.id);if(row)row.analysis=event.analysis;
    if(H.progress){H.progress.done=event.done;setProgress(`Analizando · ${event.analysis.title||''}`,event.done,event.total);}
    if(row&&!H.compat&&$('h-sort').value==='added'&&!$('h-search').value){hRows.refresh([row.id]);scheduleSummary();}else scheduleRender();
  }
  else if(event.type==='export-start'){H.progress={done:0,total:event.total,ids:new Set()};setProgress('Exportando AIFF…',0,event.total);}
  else if(event.type==='export-progress'){if(H.progress)H.progress.done=event.done;setProgress(`Exportando · ${event.title||''}`,event.done,event.total);}
});
window.wave.onHarmonicBusy(busy=>{H.busy=busy;renderSelection();syncDownloadBusy();});

async function addFrom(promise,label){
  try{const rows=await promise;if(!rows)return;const added=addRows(rows);if(rows.length)notice(`${added} ${added===1?'canción añadida':'canciones añadidas'}${rows.length-added?` · ${rows.length-added} ya estaban en la lista`:''}${label?' '+label:''}.`,'success','h-notice');}
  catch(error){notice(error,'error','h-notice');}
}

$('h-add-folder').addEventListener('click',()=>addFrom(window.wave.harmonicPick('folder')));
$('h-add-files').addEventListener('click',()=>addFrom(window.wave.harmonicPick('files')));
$('h-from-library').addEventListener('click',()=>addFrom(window.wave.harmonicFromLibrary(null),'desde Música de este Mac'));
$('h-clear').addEventListener('click',()=>{H.rows=[];H.byId.clear();H.selected.clear();H.compat=null;save();render();notice('','','h-notice');});
$('h-analyze').addEventListener('click',()=>{
  const sel=[...H.selected].map(id=>H.byId.get(id)).filter(r=>r&&!analysed(r));
  analyze((sel.length?sel:H.rows.filter(r=>!analysed(r))).map(r=>r.id));
});
$('h-reanalyze').addEventListener('click',()=>analyze([...H.selected],true));
$('h-cancel').addEventListener('click',()=>window.wave.harmonicCancel('analyze'));
$('h-remove').addEventListener('click',()=>removeRows([...H.selected]));
$('h-deselect').addEventListener('click',()=>{H.selected.clear();render();});
$('h-select-all').addEventListener('change',()=>{for(const r of visible())$('h-select-all').checked?H.selected.add(r.id):H.selected.delete(r.id);render();});
$('h-search').addEventListener('input',render);$('h-sort').addEventListener('change',render);
$('h-compat-clear').addEventListener('click',()=>{H.compat=null;render();});
for(const [id,value] of [['h-camelot','camelot'],['h-standard','standard']])$(id).addEventListener('click',()=>{H.notation=value;localStorage.setItem('wave_h_notation',value);render();});

// exportación
for(const id of ['h-match','h-organize','h-engine','h-rbxml','h-aiff']){const node=$(id);const stored=localStorage.getItem('wave_x_'+id);if(stored!==null){if(node.type==='checkbox')node.checked=stored==='1';else node.value=stored;}node.addEventListener('change',()=>localStorage.setItem('wave_x_'+id,node.type==='checkbox'?(node.checked?'1':'0'):node.value));}
$('h-export-open').addEventListener('click',()=>{$('h-aiff-options').hidden=!$('h-aiff').checked;$('h-export').showModal();});
$('h-aiff').addEventListener('change',()=>{$('h-aiff-options').hidden=!$('h-aiff').checked;});
$('h-export-form').addEventListener('submit',async event=>{if(event.submitter?.value!=='ok')return;
  const ids=(H.selected.size?[...H.selected]:H.rows.map(r=>r.id)).filter(id=>analysed(H.byId.get(id)||{}));
  notice('','','h-notice');
  try{
    const result=await window.wave.harmonicExport(ids,{target:$('h-match').value?Number($('h-match').value):null,organize:$('h-organize').value||null,notation:H.notation,engineDJ:$('h-engine').checked,rbxml:$('h-rbxml').checked,aiff:$('h-aiff').checked});
    if(!result)return;
    const lines=[`${result.exported} de ${result.total} canciones exportadas a ${result.dst}.`,...(result.notes||[]),...(result.failures||[]).slice(0,6)];
    notice(lines.join(' '),result.failures?.length?'error':'success','h-notice');
    if(result.exported)window.wave.harmonicOpenFolder(result.dst).catch(()=>{});
  }catch(error){notice(error,'error','h-notice');}
  finally{H.progress=null;$('h-progress').hidden=true;render();}
});

// arrastrar y soltar
const zone=$('harmonic');let dragDepth=0;
zone.addEventListener('dragenter',event=>{if(!event.dataTransfer?.types.includes('Files'))return;event.preventDefault();dragDepth++;zone.classList.add('h-dragging');});
zone.addEventListener('dragover',event=>{if(event.dataTransfer?.types.includes('Files'))event.preventDefault();});
zone.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)zone.classList.remove('h-dragging');});
zone.addEventListener('drop',event=>{event.preventDefault();dragDepth=0;zone.classList.remove('h-dragging');const paths=[...event.dataTransfer.files].map(file=>window.wave.filePath(file)).filter(Boolean);if(paths.length)addFrom(window.wave.harmonicDrop(paths));});
document.addEventListener('dragover',event=>event.preventDefault());document.addEventListener('drop',event=>event.preventDefault());

// estado de reproducción
let lastHarmonicPlaying=null;
function refreshPlaying(){const id=playing?.source==='harmonic'?playing.id:null;hRows.refresh([lastHarmonicPlaying,id]);lastHarmonicPlaying=id;if(!$('downloads').hidden)renderDownloadResults();}
window.addEventListener('wave-track',refreshPlaying);audio.addEventListener('play',refreshPlaying);audio.addEventListener('pause',refreshPlaying);

// ---------- descargas (la interfaz vive en downloads.js) ----------
function syncDownloadBusy(){const busy=H.busy.includes('download');$('dl-cancel').hidden=!busy;const b=$('downloads-badge');b.hidden=!busy;b.textContent=busy?'…':'';window.dispatchEvent(new CustomEvent('wave-download-busy',{detail:busy}));}
function renderDownloadResults(){
  const box=$('dl-results');if(!box)return;
  if(!H.lastDownload.length){box.replaceChildren(element('p','Las canciones descargadas aparecerán aquí.','dl-empty'));$('dl-to-harmonic').hidden=true;return;}
  box.replaceChildren(...H.lastDownload.map(id=>{
    const row=H.byId.get(id);if(!row)return element('span');const a=row.analysis;
    const item=element('div',undefined,'dl-item');const playBtn=element('button',undefined,'icon-button');playBtn.type='button';playBtn.append(icon(playing?.source==='harmonic'&&playing.id===row.id&&!audio.paused?'pause':'play'));playBtn.setAttribute('aria-label','Reproducir');playBtn.addEventListener('click',()=>play(row));
    const text=element('div',undefined,'h-song-text');text.append(element('strong',titleOf(row)),element('span',[artistOf(row),row.folder].filter(Boolean).join(' · ')));
    const meta=element('div',undefined,'dl-meta');
    if(analysed(row)){meta.append(element('span',`${Math.round(a.bpm)} BPM`,'dl-bpm'),keyPill(row));}
    else meta.append(element('span',a?.status==='Error'?'Error':H.progress?.ids?.has(row.id)?'Analizando…':'Sin analizar',a?.status==='Error'?'h-error':'h-pending'));
    item.append(playBtn,text,meta);return item;
  }));
  $('dl-to-harmonic').hidden=false;
}
async function refreshStatus(){
  try{
    const s=H.status=await window.wave.harmonicStatus();
    const tools=[['Motor DJ Harmonic',s.engine,'Análisis y exportación'],['beatportdl',s.beatport,'Beatport'],['scdl',s.scdl,'SoundCloud'],['yt-dlp',s.ytdlp,'Otras webs']];
    $('dl-tools').replaceChildren(...tools.map(([name,ok,role])=>{const chip=element('div',undefined,`dl-tool ${ok?'ok':'missing'}`);chip.append(element('i'),element('strong',name),element('span',ok?role:'No encontrado'));return chip;}));
    $('dl-workers').value=String(s.workers||0);$('dl-path-download').textContent=s.downloadDir;$('dl-path-beatport').textContent=s.beatportDir;$('dl-path-engine').textContent=s.engineDir;
    H.busy=s.busy;syncDownloadBusy();renderSelection();
    if(!s.engine)notice(`No se encuentra el motor de DJ Harmonic en ${s.engineDir}. Cámbialo en Descargas → Herramientas y carpetas.`,'error','h-notice');
  }catch(error){notice(error,'error','dl-notice');}
}
$('dl-workers').addEventListener('change',()=>window.wave.harmonicWorkers(Number($('dl-workers').value)).catch(error=>notice(error,'error','dl-notice')));
$('dl-cancel').addEventListener('click',()=>window.wave.harmonicCancel('download'));
$('dl-to-harmonic').addEventListener('click',()=>window.wave.switchSource('harmonic'));
$('dl-open-folder').addEventListener('click',()=>window.wave.harmonicOpenFolder('downloads').catch(error=>notice(error,'error','dl-notice')));
for(const button of document.querySelectorAll('[data-setting]'))button.addEventListener('click',async()=>{try{await window.wave.harmonicSetting(button.dataset.setting);await refreshStatus();}catch(error){notice(error,'error','dl-notice');}});
window.addEventListener('wave-source',event=>{if(event.detail==='harmonic'||event.detail==='downloads'){refreshStatus();render();}});

window.waveHarmonic={addRows,analyze,status:()=>H.status,setLastDownload:ids=>{H.lastDownload=ids;},refreshStatus};

// restaurar la lista anterior
(async()=>{
  let paths=[];try{paths=JSON.parse(localStorage.getItem(STORE)||'[]');}catch{}
  render();refreshStatus();
  if(Array.isArray(paths)&&paths.length){try{addRows(await window.wave.harmonicDrop(paths.slice(0,5000)));}catch(error){console.error('No se pudo restaurar la lista de análisis',error);}}
})();
})();
