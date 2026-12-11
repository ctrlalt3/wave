// Descargas: búsqueda en Beatport, vista previa de enlaces, selección de canciones y cola por canción.
// Usa los helpers globales de app.js ($, element, icon, action, iconAction, notice, playTrack, audio).
(()=>{
const D={mode:localStorage.getItem('wave_dl_mode')||'search',results:null,preview:null,selected:new Set(),queue:new Map(),stack:[]};
const NOTICE='dl-notice';
const fmtLength=ms=>{if(!ms)return '—';const s=Math.round(ms/1000);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
const keyNumber=cam=>{const m=/^(\d{1,2})[AB]$/.exec(cam||'');return m?Number(m[1]):0;};
const err=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');

// ---------- modos ----------
function setMode(mode){
  D.mode=mode;try{localStorage.setItem('wave_dl_mode',mode);}catch{}
  for(const [id,value] of [['dl-mode-search','search'],['dl-mode-links','links'],['dl-mode-convert','convert'],['dl-mode-linked','linked']]){$(id).classList.toggle('active',mode===value);$(id).setAttribute('aria-pressed',String(mode===value));}
  $('dl-search-pane').hidden=mode!=='search';$('dl-links-pane').hidden=mode!=='links';$('dl-convert-pane').hidden=mode!=='convert';$('dl-linked-pane').hidden=mode!=='linked';
  $('downloads').dataset.mode=mode;modeInput().focus();if(mode==='linked')window.dispatchEvent(new Event('wave-linked'));
}
const modeInput=()=>D.mode==='search'?$('bp-query'):D.mode==='links'?$('dl-urls'):D.mode==='convert'?$('cv-url'):$('dl-mode-linked');
$('dl-mode-search').addEventListener('click',()=>setMode('search'));$('dl-mode-links').addEventListener('click',()=>setMode('links'));$('dl-mode-convert').addEventListener('click',()=>setMode('convert'));$('dl-mode-linked').addEventListener('click',()=>setMode('linked'));

// ---------- carga con reintento ----------
// Solo cuenta la última petición: una respuesta lenta no pisa a la que se pidió después.
let latest=0;
function showError(message,retry){$('dl-error').hidden=!message;$('dl-error-text').textContent=message||'';D.retry=retry;}
async function load(label,request,show){
  const mine=++latest;showError('');notice(label,'loading',NOTICE);
  try{const data=await request();if(mine!==latest)return;notice('','',NOTICE);show(data);}
  catch(error){if(mine!==latest)return;notice('','',NOTICE);showError(err(error),()=>load(label,request,show));}
}
$('dl-retry').addEventListener('click',()=>D.retry?.());

// ---------- resultados (colecciones) ----------
function showResults(view){
  D.results=view;D.preview=null;$('dl-preview').hidden=true;const box=$('bp-results');box.hidden=false;box.replaceChildren();
  if(!view)return;
  if(!view.items.length){box.append(element('p',view.empty||'Sin resultados.','dl-empty'));return;}
  box.append(element('div',view.heading,'bp-heading'));
  const list=element('div',undefined,'bp-list');
  for(const item of view.items){
    const row=action(undefined,()=>openCollection(item),'bp-item');
    const art=element('span',undefined,'bp-art');if(item.image){const img=element('img');img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';img.src=item.image;art.append(img);}else art.append(icon('music'));
    const text=element('span',undefined,'bp-text');text.append(element('strong',item.name),element('small',[item.by,item.label,item.count!=null?`${item.count} canciones`:'',item.date?.slice(0,4)].filter(Boolean).join(' · ')));
    row.append(art,text,icon('arrow-right'));list.append(row);
  }
  box.append(list);
}
function openCollection(item){
  const back=D.results;
  return load('Leyendo el contenido…',()=>window.wave.bpContents({type:item.type,id:item.id}),data=>showPreview({...data,image:item.image,back}));
}

// ---------- búsqueda ----------
$('bp-form').addEventListener('submit',event=>{
  event.preventDefault();const query=$('bp-query').value.trim(),type=$('bp-type').value;
  // Un enlace pegado en el buscador se abre como enlace, no se busca como texto.
  if(/^(https?:\/\/|(www\.)?(beatport|soundcloud)\.com\/)/i.test(query)){setMode('links');$('dl-urls').value=query.replace(/^(?!https?:)/i,'https://');describeLinks();$('dl-form').requestSubmit();return;}
  if(query.length<2){notice('Escribe al menos dos caracteres.','error',NOTICE);return;}
  load('Buscando en Beatport…',()=>window.wave.bpSearch(query,type),result=>{
    if(type==='tracks')showPreview({title:`«${query}» en Beatport`,kind:'Búsqueda',source:'beatport',tracks:result.items,back:null,search:true});
    else showResults({heading:`${result.items.length} resultados para «${query}»`,items:result.items,empty:`Sin resultados para «${query}».`});
  });
});
$('bp-mine').addEventListener('click',()=>load('Leyendo tus playlists de Beatport…',()=>window.wave.bpMine(),items=>showResults({heading:'Mis playlists de Beatport',items,empty:'No tienes playlists en Beatport.'})));

// ---------- enlaces pegados ----------
// Separa también enlaces pegados sin espacio («…/123https://…»).
function linksOf(text){return [...new Set((String(text).replace(/(\S)(https?:\/\/)/gi,'$1 $2').match(/https?:\/\/\S+/gi)||[]).map(u=>u.replace(/[.,;)]+$/,'')))];}
function describeLinks(){
  const urls=linksOf($('dl-urls').value);
  if(!urls.length){$('dl-detected').textContent='Pega un enlace por línea: canción, lanzamiento, chart, playlist, artista o sello.';return;}
  const bp=urls.filter(u=>/beatport\.com\//i.test(u)).length,sc=urls.filter(u=>/soundcloud\.com\//i.test(u)).length,other=urls.length-bp-sc;
  $('dl-detected').textContent=`${urls.length} ${urls.length===1?'enlace':'enlaces'}: ${[bp&&`${bp} Beatport`,sc&&`${sc} SoundCloud`,other&&`${other} de otras webs`].filter(Boolean).join(' · ')}`;
}
$('dl-urls').addEventListener('input',describeLinks);
$('dl-urls').addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)){event.preventDefault();$('dl-form').requestSubmit();}});
async function previewLinks(urls){
  const mine=++latest;showError('');notice(urls.length>1?`Leyendo ${urls.length} enlaces…`:'Leyendo el enlace…','loading',NOTICE);
  let reason='';
  const merged={title:urls.length>1?`${urls.length} enlaces`:'',kind:'',source:'link',tracks:[],failed:[]};
  for(const url of urls){
    try{const data=await window.wave.linkPreview(url);if(urls.length===1){merged.title=data.title;merged.kind=data.kind;}
      if(!data.tracks.length)merged.failed.push(url);else merged.tracks.push(...data.tracks.map((t,i)=>({...t,bpId:data.source==='beatport'?t.id:null,id:`${data.source}:${t.id}:${merged.tracks.length+i}`})));}
    catch(error){merged.failed.push(url);reason=err(error);}
    if(mine!==latest)return;
  }
  if(!merged.tracks.length){notice('','',NOTICE);showError(`${reason||`No se puede previsualizar ${urls.length===1?'este enlace':'estos enlaces'}.`} También puedes usar «Descargar sin ver».`,()=>previewLinks(urls));return;}
  notice(merged.failed.length?`${merged.failed.length} ${merged.failed.length===1?'enlace no se pudo':'enlaces no se pudieron'} previsualizar; puedes descargarlos sin ver.`:'',merged.failed.length?'error':'loading',NOTICE);
  showPreview({...merged,back:null});
}
$('dl-form').addEventListener('submit',event=>{
  event.preventDefault();const urls=linksOf($('dl-urls').value);
  if(!urls.length){notice('Pega al menos un enlace que empiece por https://','error',NOTICE);return;}
  previewLinks(urls);
});
$('dl-direct').addEventListener('click',()=>{const urls=linksOf($('dl-urls').value);if(!urls.length){notice('Pega al menos un enlace.','error',NOTICE);return;}startDownload(urls.map(url=>({url,title:url,artists:[]})));});

// ---------- vista previa ----------
function showPreview(data){
  // En una búsqueda no se preselecciona nada; en una playlist o chart, todo lo que falta y está disponible.
  D.preview=data;D.selected=new Set(data.search?[]:data.tracks.filter(t=>!t.owned&&t.available!==false).map(t=>String(t.id)));
  $('bp-results').hidden=true;$('dl-preview').hidden=false;
  $('pv-title').textContent=data.title||'Vista previa';
  const owned=data.tracks.filter(t=>t.owned).length;
  $('pv-sub').textContent=[data.kind,`${data.tracks.length} ${data.tracks.length===1?'canción':'canciones'}`,owned?`${owned} ya las tienes`:''].filter(Boolean).join(' · ');
  $('pv-art').hidden=!data.image;if(data.image)$('pv-art').src=data.image;
  $('pv-back').hidden=!data.back;
  const keys=[...new Set(data.tracks.map(t=>t.camelot).filter(Boolean))].sort((a,b)=>keyNumber(a)-keyNumber(b)||a.localeCompare(b));
  $('pv-key').replaceChildren(element('option','Todos'),...keys.map(k=>{const o=element('option',k);o.value=k;return o;}));$('pv-key').firstChild.value='';
  for(const id of ['pv-filter','pv-bpm-min','pv-bpm-max'])$(id).value='';
  const hasBpm=data.tracks.some(t=>t.bpm);for(const node of [$('pv-bpm-min').parentElement,$('pv-key').parentElement])node.hidden=!hasBpm;
  renderPreview();
}
$('pv-back').addEventListener('click',()=>{const back=D.preview?.back;$('dl-preview').hidden=true;$('bp-results').hidden=false;D.preview=null;if(back)showResults(back);});
function visiblePreview(){
  if(!D.preview)return [];const q=$('pv-filter').value.trim().toLowerCase(),min=Number($('pv-bpm-min').value)||0,max=Number($('pv-bpm-max').value)||0,key=$('pv-key').value,hide=$('pv-hide-owned').checked;
  return D.preview.tracks.filter(t=>(!q||`${t.title} ${t.mix} ${t.artists.join(' ')} ${t.genre} ${t.label||''}`.toLowerCase().includes(q))&&(!min||t.bpm>=min)&&(!max||t.bpm<=max)&&(!key||t.camelot===key)&&(!hide||!t.owned));
}
function bpIdOf(t){return t.bpId??(D.preview?.source==='beatport'?t.id:null);}
function sampleTrack(t){return {id:`bp${bpIdOf(t)}`,name:`${t.title}${t.mix?` (${t.mix})`:''}`,artist:t.artists.join(', '),folder:'Muestra de Beatport',url:`wave-audio://preview/${bpIdOf(t)}`};}
function previewRow(t){
  const id=String(t.id),tr=element('tr');tr.dataset.id=id;tr.classList.toggle('owned',Boolean(t.owned));tr.classList.toggle('selected',D.selected.has(id));
  const check=element('input');check.type='checkbox';check.checked=D.selected.has(id);check.setAttribute('aria-label',`Seleccionar ${t.title}`);
  check.addEventListener('change',()=>{check.checked?D.selected.add(id):D.selected.delete(id);tr.classList.toggle('selected',check.checked);updateBar();});
  const c0=element('td',undefined,'check-col');c0.append(check);
  const songCell=element('td');const song=element('div',undefined,'pv-song');songCell.append(song);
  if(t.sample&&bpIdOf(t)){const isPlaying=playing?.source==='preview'&&playing.id===`bp${bpIdOf(t)}`&&!audio.paused;const b=element('button',undefined,'h-play icon-button');b.type='button';b.append(icon(isPlaying?'pause':'play'));b.setAttribute('aria-label',isPlaying?'Pausar muestra':'Escuchar muestra');b.title='Escuchar muestra';
    b.addEventListener('click',event=>{event.stopPropagation();const track=sampleTrack(t);if(playing?.source==='preview'&&playing.id===track.id){togglePlayback();return;}playbackQueue=visiblePreview().filter(x=>x.sample&&bpIdOf(x)).map(sampleTrack);playbackSource='preview';playTrack(track,'preview',true);});song.append(b);}
  else song.append(element('span',undefined,'pv-noplay'));
  const art=element('span',undefined,'bp-art small');if(t.image){const img=element('img');img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';img.src=t.image;img.addEventListener('error',()=>img.remove());art.append(img);}else art.append(icon('music'));
  const text=element('div',undefined,'h-song-text');const title=element('strong',t.title);if(t.mix){title.append(' ',element('span',t.mix,'pv-mix'));}
  text.append(title,element('span',[t.artists.join(', '),t.label].filter(Boolean).join(' · ')));song.append(art,text);
  const bpm=element('td',t.bpm?String(Math.round(t.bpm)):'—','h-num pv-tempo');
  const keyCell=element('td',undefined,'h-num');const n=keyNumber(t.camelot);const pill=element('span',t.camelot||'—',`h-key small${n?' k'+n:''}`);pill.title=t.keyName||'';keyCell.append(pill);
  const genre=element('td',t.genre||'—','pv-genre');const len=element('td',fmtLength(t.length),'h-num pv-len');
  const status=element('td',undefined,'pv-status');const q=D.queue.get(t.url);
  if(q)status.append(element('span',q.state==='done'?'Descargada':STATES[q.state],`pv-badge ${q.state}`));
  else if(t.owned)status.append(element('span','Ya la tienes','pv-badge owned'));
  else if(t.available===false){const b=element('span','Restringida','pv-badge error');b.title='Beatport la marca como no disponible en tu territorio; la descarga puede fallar.';status.append(b);}
  if(q?.error)status.title=q.error;
  tr.append(c0,songCell,bpm,keyCell,genre,len,status);
  tr.addEventListener('click',event=>{if(event.target.closest('button,input'))return;check.checked=!check.checked;check.dispatchEvent(new Event('change'));});
  return tr;
}
const pvRows=new VirtualRows({body:$('pv-list'),columns:7,keyOf:t=>String(t.id),renderRow:previewRow,threshold:60,overscan:12});
function renderPreview(){const rows=visiblePreview();pvRows.setItems(rows);$('pv-all').checked=rows.length>0&&rows.every(t=>D.selected.has(String(t.id)));updateBar();}
function destinationOf(){const st=window.waveHarmonic?.status()||{};const beatport=D.preview?.source==='beatport'||D.preview?.tracks?.some(t=>/beatport\.com/.test(t.url||''));return beatport?(st.beatportDest||st.downloadDir||''):(st.downloadDir||'');}
function shortPath(p){return String(p||'').replace(/^\/Users\/[^/]+/,'~');}
function updateBar(){const dest=destinationOf();$('pv-dest').hidden=!dest;$('pv-dest-text').textContent=dest?`Se guardan en ${shortPath(dest)}`:'';$('pv-dest').dataset.path=dest;
  const n=D.preview?D.preview.tracks.filter(t=>D.selected.has(String(t.id))).length:0;const total=D.preview?.tracks.length||0;
  $('pv-count').textContent=`${n} de ${total} seleccionadas`;$('pv-download').disabled=!n||D.downloading;
  $('pv-download').lastChild.textContent=n?` Descargar ${n}`:' Descargar';
}
for(const id of ['pv-filter','pv-bpm-min','pv-bpm-max','pv-key','pv-hide-owned'])$(id).addEventListener(id==='pv-key'||id==='pv-hide-owned'?'change':'input',renderPreview);
$('pv-all').addEventListener('change',()=>{for(const t of visiblePreview()){$('pv-all').checked?D.selected.add(String(t.id)):D.selected.delete(String(t.id));}renderPreview();});
$('pv-dest').addEventListener('click',()=>{const p=$('pv-dest').dataset.path;if(p)window.wave.harmonicOpenFolder(p).catch(error=>notice(err(error),'error',NOTICE));});
$('pv-download').addEventListener('click',()=>{const tracks=D.preview.tracks.filter(t=>D.selected.has(String(t.id)));if(tracks.length)startDownload(tracks);});
// Al reproducir muestras solo se repintan la fila anterior y la actual (sin recargar todas las carátulas).
let lastSampleRow=null;
function refreshSampleRows(){if(!D.preview)return;const current=playing?.source==='preview'?D.preview.tracks.find(t=>`bp${bpIdOf(t)}`===playing.id):null;const ids=[lastSampleRow,current?String(current.id):null];lastSampleRow=current?String(current.id):null;pvRows.refresh(ids);}
window.addEventListener('wave-track',refreshSampleRows);for(const name of ['play','pause'])audio.addEventListener(name,refreshSampleRows);

// Barra de selección integrada: se oculta al bajar y reaparece al subir o al llegar al final.
{const scroller=$('downloads');let last=0;scroller.addEventListener('scroll',()=>{const top=scroller.scrollTop,bottom=top+scroller.clientHeight>=scroller.scrollHeight-40;const down=top>last+6,up=top<last-6;if(down&&!bottom)$('pv-bar').classList.add('pv-bar-hidden');else if(up||bottom)$('pv-bar').classList.remove('pv-bar-hidden');if(down||up)last=top;},{passive:true});}

// ---------- cola ----------
const STATES={queued:'En cola',active:'Descargando…',done:'Hecha',error:'Error',cancelled:'Cancelada'};
function renderQueue(){
  const wrap=$('dl-queue-wrap');wrap.hidden=!D.queue.size;if(!D.queue.size)return;
  const items=[...D.queue.values()];const done=items.filter(i=>i.state==='done').length,errors=items.filter(i=>i.state==='error').length;
  $('dl-progress-count').textContent=`${done+errors} de ${items.length}${errors?` · ${errors} con error`:''}`;
  $('dl-queue').replaceChildren(...items.map(item=>{
    const row=element('div',undefined,`dl-q ${item.state}`);const dot=element('i');
    const text=element('div',undefined,'h-song-text');text.append(element('strong',item.title),element('span',item.state==='error'?item.error||'Error':item.artists?.join(', ')||(item.url===item.title?'':item.url)));
    row.append(dot,text,element('span',STATES[item.state],'dl-q-state'));return row;}));
}
async function startDownload(tracks){
  if(D.downloading){notice('Ya hay una descarga en curso.','error',NOTICE);return;}
  D.downloading=true;D.queue=new Map(tracks.map(t=>[t.url,{url:t.url,title:`${t.title}${t.mix?` (${t.mix})`:''}`,artists:t.artists,state:'queued'}]));
  renderQueue();updateBar();if(D.preview)renderPreview();$('dl-to-harmonic').hidden=true;$('dl-cancel').hidden=false;
  notice('','',NOTICE);log(`— ${new Date().toLocaleTimeString('es-ES')} · ${tracks.length} ${tracks.length===1?'canción':'canciones'}`);
  try{
    const result=await window.wave.download(tracks.map(t=>t.url));
    // Sin evento propio (el puente reescribe algunos enlaces): vale el resultado global.
    for(const item of D.queue.values())if(item.state==='queued'||item.state==='active'){item.state=result.cancelled?'cancelled':result.errors.length?'error':'done';if(item.state==='error')item.error=result.errors[0].split(': ').slice(1).join(': ');}
    window.waveHarmonic?.addRows(result.files);window.waveHarmonic?.setLastDownload(result.files.map(f=>f.id));
    const where=shortPath(tracks.some(t=>/beatport\.com/.test(t.url||''))?(window.waveHarmonic?.status()?.beatportDest||result.dest):result.dest);
    const msg=result.cancelled?`Descarga detenida. ${result.files.length} archivos nuevos.`:result.files.length?`${result.files.length} ${result.files.length===1?'archivo nuevo':'archivos nuevos'} en ${where}.`:'No se descargó ningún archivo nuevo (puede que ya existieran).';
    notice(msg,result.errors.length?'error':result.files.length?'success':'loading',NOTICE);
    if(result.files.length){$('dl-to-harmonic').hidden=false;if($('dl-analyze').checked&&window.waveHarmonic?.status()?.engine)window.waveHarmonic.analyze(result.files.map(f=>f.id));}
  }catch(error){notice(err(error),'error',NOTICE);for(const item of D.queue.values())if(item.state==='queued'||item.state==='active'){item.state='error';item.error=err(error);}}
  finally{D.downloading=false;$('dl-cancel').hidden=true;renderQueue();updateBar();if(D.preview)renderPreview();}
}
function log(line){const pre=$('dl-log');const lines=pre.textContent?pre.textContent.split('\n'):[];lines.push(line);pre.textContent=lines.slice(-500).join('\n');pre.scrollTop=pre.scrollHeight;}
window.wave.onDownload(event=>{
  if(event.type==='log'){log(event.line);return;}
  if(event.type==='progress'){const item=D.queue.get(event.url);if(item){item.state='active';renderQueue();if(D.preview)renderPreview();}}
  if(event.type==='item'){const item=D.queue.get(event.url);if(item){item.state=event.ok?'done':'error';item.error=event.error;renderQueue();if(D.preview)renderPreview();}}
});
$('dl-log-clear').addEventListener('click',()=>{$('dl-log').textContent='';});
window.addEventListener('wave-source',event=>{if(event.detail==='downloads')setTimeout(()=>modeInput().focus(),0);});
setMode(['links','convert'].includes(D.mode)?D.mode:'search');
// «Pasar a Beatport» (convert.js) reutiliza la cola de descarga.
window.waveDownloads={start:startDownload,busy:()=>Boolean(D.downloading)};
})();
