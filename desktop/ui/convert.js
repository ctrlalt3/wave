// Pasar a Beatport: playlist de Spotify o SoundCloud → coincidencias en Beatport → playlist en Beatport o descarga.
// Usa los helpers globales de app.js/player.js y la cola de downloads.js (window.waveDownloads).
(()=>{
const C={source:null,rows:[],selected:new Set(),filter:'all',busy:false,created:null};
const NOTICE='dl-notice';
const err=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');
const keyNumber=cam=>{const m=/^(\d{1,2})[AB]$/.exec(cam||'');return m?Number(m[1]):0;};
const label=t=>`${t.artists.join(', ')} – ${t.title}${t.mix?` (${t.mix})`:''}`;
// Se preseleccionan las coincidencias seguras; las de confianza baja solo se proponen.
const isOk=row=>row.match&&(row.confidence==='alta'||row.confidence==='media');
const stateOf=row=>row.pending?'pending':!row.match?'missing':isOk(row)?'ok':'review';

function progress(text,done,total){
  $('cv-progress').hidden=text==null;if(text==null)return;
  $('cv-progress-label').textContent=text;$('cv-progress-count').textContent=total?`${done} de ${total}`:'';
  $('cv-bar-fill').style.width=total?`${Math.round(done/total*100)}%`:'8%';
}
function setBusy(on){C.busy=on;$('cv-go').disabled=on;$('cv-mine').disabled=on;$('cv-cancel').hidden=!on;updateBar();}

// ---------- leer y buscar ----------
async function convert(url){
  if(C.busy)return;
  $('cv-sp-list').hidden=true;$('cv-view').hidden=true;C.created=null;$('cv-open').hidden=true;notice('','',NOTICE);
  setBusy(true);progress(/soundcloud/i.test(url)?'Leyendo la playlist de SoundCloud (puede tardar un poco)…':'Leyendo la playlist…');
  try{
    const source=await window.wave.cvRead(url);
    if(!source.tracks.length)throw new Error('La playlist está vacía o no se pudo leer.');
    C.source=source;C.rows=source.tracks.map(track=>({...track,index:Number(track.key.slice(2))+(track.key.startsWith("sp")?1:0),pending:true,match:null,candidates:[]}));C.selected=new Set();
    $('cv-name').value=source.title||'';showView();
    progress('Buscando en Beatport…',0,C.rows.length);
    const {results,cancelled}=await window.wave.cvMatch(C.rows.map(({key,title,mix,artists})=>({key,title,mix,artists})));
    const found=C.rows.filter(isOk).length,review=C.rows.filter(r=>stateOf(r)==='review').length;
    // Si no salió nada porque Beatport falló (sesión caducada, sin red), se dice la causa y no «0 encontradas».
    const failure=!found&&!review&&results.find(r=>r?.error)?.error;
    notice(failure||`${cancelled?'Búsqueda detenida. ':''}${found} de ${C.rows.length} encontradas en Beatport${review?` · ${review} para revisar`:''}.`,found?'success':'error',NOTICE);
  }catch(error){if(!/cancelad/i.test(err(error)))notice(err(error),'error',NOTICE);}
  finally{C.rows.forEach(row=>{row.pending=false;});setBusy(false);progress(null);if(C.source)render();}
}
window.wave.onConvert(event=>{
  if(event.type==='read'){progress('Leyendo la playlist de SoundCloud…',event.read,event.total);return;}
  if(event.type!=='match'||!C.rows[event.index])return;
  const row=C.rows[event.index];Object.assign(row,{pending:false,match:event.result.match,confidence:event.result.confidence,candidates:event.result.candidates,error:event.result.error});
  if(isOk(row))C.selected.add(row.key);
  const done=C.rows.filter(r=>!r.pending).length;progress('Buscando en Beatport…',done,C.rows.length);
  rows.refresh([row.key]);updateBar();updateSub();
});
$('cv-form').addEventListener('submit',event=>{
  event.preventDefault();const url=$('cv-url').value.trim();
  if(!/^(https?:\/\/|spotify:)/i.test(url)){notice('Pega el enlace de una playlist de Spotify o SoundCloud.','error',NOTICE);return;}
  convert(url);
});
$('cv-cancel').addEventListener('click',()=>window.wave.cvCancel());
$('cv-mine').addEventListener('click',async()=>{
  notice('Leyendo tus playlists de Spotify…','loading',NOTICE);
  try{
    const list=await window.wave.spPlaylists();notice('','',NOTICE);const box=$('cv-sp-list');box.hidden=false;
    box.replaceChildren(...list.map(item=>{
      const row=action(undefined,()=>{const url=`https://open.spotify.com/playlist/${item.id}`;$('cv-url').value=url;convert(url);},'bp-item');
      const art=element('span',undefined,'bp-art');if(item.cover){const img=element('img');img.alt='';img.referrerPolicy='no-referrer';img.src=item.cover;art.append(img);}else art.append(icon('music'));
      const text=element('span',undefined,'bp-text');text.append(element('strong',item.name),element('small',[item.owner,item.count!=null?`${item.count} canciones`:''].filter(Boolean).join(' · ')));
      row.append(art,text,icon('arrow-right'));return row;}));
    if(!list.length)box.append(element('p','No tienes playlists en Spotify.','dl-empty'));
  }catch(error){notice(/conecta/i.test(err(error))?'Conecta tu cuenta en la sección Spotify para ver tus playlists. También puedes pegar el enlace de cualquier playlist pública.':err(error),'error',NOTICE);}
});

// ---------- tabla ----------
function showView(){
  const s=C.source;$('cv-view').hidden=false;$('cv-title').textContent=s.title||s.service;
  $('cv-art').hidden=!s.image;if(s.image){$('cv-art').referrerPolicy='no-referrer';$('cv-art').src=s.image;}
  $('cv-filter').value='';setFilter('all');
}
function updateSub(){
  const s=C.source;if(!s)return;const ok=C.rows.filter(isOk).length,owned=C.rows.filter(r=>r.match?.owned).length;
  $('cv-sub').textContent=[s.service,s.by!==s.service?s.by:'',`${C.rows.length} canciones`,C.rows.some(r=>!r.pending)?`${ok} en Beatport`:'',owned?`${owned} ya las tienes`:'',s.unavailable?`${s.unavailable} no disponibles en ${s.service}`:'',s.partial?'puede que solo se lean las 100 primeras: conecta Spotify para leerla entera':''].filter(Boolean).join(' · ');
}
function visible(){
  const q=$('cv-filter').value.trim().toLowerCase();
  return C.rows.filter(row=>(C.filter==='all'||stateOf(row)===C.filter)&&(!q||`${row.original} ${row.match?label(row.match):''}`.toLowerCase().includes(q)));
}
function setFilter(value){
  C.filter=value;for(const b of document.querySelectorAll('[data-cv-filter]')){b.classList.toggle('active',b.dataset.cvFilter===value);b.setAttribute('aria-pressed',String(b.dataset.cvFilter===value));}
  render();
}
for(const b of document.querySelectorAll('[data-cv-filter]'))b.addEventListener('click',()=>setFilter(b.dataset.cvFilter));
$('cv-filter').addEventListener('input',render);
function render(){const list=visible();rows.setItems(list);$('cv-all').checked=list.some(r=>r.match)&&list.filter(r=>r.match).every(r=>C.selected.has(r.key));updateSub();updateBar();}
$('cv-all').addEventListener('change',()=>{for(const row of visible())if(row.match)$('cv-all').checked?C.selected.add(row.key):C.selected.delete(row.key);render();});

function sampleTrack(t){return {id:`bp${t.id}`,name:`${t.title}${t.mix?` (${t.mix})`:''}`,artist:t.artists.join(', '),folder:'Muestra de Beatport',url:`wave-audio://preview/${t.id}`};}
function choose(row,candidate){row.match=candidate;row.confidence=candidate?candidate.manual?'media':candidate.score>=0.82?'alta':candidate.score>=0.62?'media':'baja':null;if(candidate)C.selected.add(row.key);else C.selected.delete(row.key);rows.refresh([row.key]);updateBar();updateSub();}
async function manualSearch(row,cell){
  const form=element('form',undefined,'cv-manual');const input=element('input');input.type='search';input.value=`${row.artists[0]||''} ${row.title}`.trim();input.setAttribute('aria-label','Buscar en Beatport');
  form.append(input,action('Cancelar',()=>rows.refresh([row.key]),'h-quiet'));cell.replaceChildren(form);input.focus();input.select();
  form.addEventListener('submit',async event=>{
    event.preventDefault();input.disabled=true;
    try{const result=await window.wave.bpSearch(input.value,'tracks');row.candidates=result.items.slice(0,10).map(c=>({...c,score:null,manual:true}));
      if(!row.candidates.length){notice(`Sin resultados para «${input.value}».`,'error',NOTICE);input.disabled=false;return;}choose(row,row.candidates[0]);}
    catch(error){notice(err(error),'error',NOTICE);input.disabled=false;}
  });
}
function renderRow(row){
  const tr=element('tr');tr.dataset.id=row.key;const m=row.match,state=stateOf(row);tr.classList.toggle('selected',C.selected.has(row.key));tr.classList.add(`cv-${state}`);
  const check=element('input');check.type='checkbox';check.disabled=!m;check.checked=C.selected.has(row.key);check.setAttribute('aria-label',`Incluir ${row.title}`);
  check.addEventListener('change',()=>{check.checked?C.selected.add(row.key):C.selected.delete(row.key);tr.classList.toggle('selected',check.checked);updateBar();});
  const c0=element('td',undefined,'check-col');c0.append(check);
  const original=element('td',undefined,'cv-original');const o=element('div',undefined,'h-song-text');o.append(element('strong',`${row.title}${row.mix?` (${row.mix})`:''}`),element('span',row.artists.join(', ')));o.title=row.original;original.append(o);
  const target=element('td',undefined,'cv-target');const song=element('div',undefined,'pv-song');target.append(song);
  if(row.pending)song.append(element('span','Buscando…','cv-muted'));
  else if(!m){song.append(element('span',row.error||'No encontrada','cv-muted'));}
  else{
    if(m.sample){const isPlaying=playing?.source==='preview'&&playing.id===`bp${m.id}`&&!audio.paused;const b=element('button',undefined,'h-play icon-button');b.type='button';b.append(icon(isPlaying?'pause':'play'));b.setAttribute('aria-label',isPlaying?'Pausar muestra':'Escuchar muestra');
      b.addEventListener('click',event=>{event.stopPropagation();const track=sampleTrack(m);if(playing?.source==='preview'&&playing.id===track.id){togglePlayback();return;}playbackQueue=visible().filter(r=>r.match?.sample).map(r=>sampleTrack(r.match));playbackSource='preview';playTrack(track,'preview',true);});song.append(b);}
    else song.append(element('span',undefined,'pv-noplay'));
    const art=element('span',undefined,'bp-art small');if(m.image){const img=element('img');img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';img.src=m.image;img.addEventListener('error',()=>img.remove());art.append(img);}else art.append(icon('music'));
    const text=element('div',undefined,'h-song-text');const title=element('strong',m.title);if(m.mix)title.append(' ',element('span',m.mix,'pv-mix'));text.append(title,element('span',[m.artists.join(', '),m.label].filter(Boolean).join(' · ')));song.append(art,text);
  }
  // Otras coincidencias y búsqueda manual.
  if(!row.pending){
    const tools=element('div',undefined,'cv-tools');
    if(row.candidates.length>1||(row.candidates.length&&!m)){
      const select=element('select');select.setAttribute('aria-label','Elegir otra coincidencia');
      select.append(...row.candidates.map((c,i)=>{const op=element('option',`${label(c)}${c.score!=null?` · ${Math.round(c.score*100)}%`:''}`);op.value=String(i);op.selected=m?.id===c.id;return op;}));
      const none=element('option','— Ninguna —');none.value='';none.selected=!m;select.append(none);
      select.addEventListener('change',()=>choose(row,select.value===''?null:row.candidates[Number(select.value)]));tools.append(select);
    }
    tools.append(action('Buscar…',()=>manualSearch(row,target),'h-quiet'));target.append(tools);
  }
  const bpm=element('td',m?.bpm?String(Math.round(m.bpm)):'—','h-num pv-tempo');
  const keyCell=element('td',undefined,'h-num');const n=keyNumber(m?.camelot);const pill=element('span',m?.camelot||'—',`h-key small${n?' k'+n:''}`);keyCell.append(pill);
  const status=element('td',undefined,'pv-status');
  if(row.pending)status.append(element('span','…','pv-badge'));
  else if(!m)status.append(element('span','No encontrada','pv-badge error'));
  else{
    const badge=element('span',m.manual?'Elegida':row.confidence==='alta'?`Segura · ${Math.round(m.score*100)}%`:row.confidence==='media'?`Probable · ${Math.round(m.score*100)}%`:`Dudosa · ${Math.round(m.score*100)}%`,`pv-badge ${row.confidence==='alta'||m.manual?'done':row.confidence==='media'?'active':'error'}`);
    badge.title=row.confidence==='baja'?'Puede ser otra canción u otro remix: escúchala antes de incluirla.':'';status.append(badge);
    if(m.owned)status.append(element('span','Ya la tienes','pv-badge owned'));
  }
  tr.append(c0,original,target,bpm,keyCell,status);
  tr.addEventListener('click',event=>{if(event.target.closest('button,input,select,form')||!m)return;check.checked=!check.checked;check.dispatchEvent(new Event('change'));});
  return tr;
}
const rows=new VirtualRows({body:$('cv-list'),columns:6,keyOf:row=>row.key,renderRow,threshold:60,overscan:12});
let lastSample=null;
function refreshSample(){if(!C.source)return;const current=playing?.source==='preview'?C.rows.find(r=>r.match&&`bp${r.match.id}`===playing.id):null;rows.refresh([lastSample,current?.key].filter(Boolean));lastSample=current?.key||null;}
window.addEventListener('wave-track',refreshSample);for(const name of ['play','pause'])audio.addEventListener(name,refreshSample);

// ---------- acciones ----------
const chosen=()=>C.rows.filter(row=>row.match&&C.selected.has(row.key));
function updateBar(){
  const list=chosen(),missing=list.filter(r=>!r.match.owned),notFound=C.rows.filter(r=>!r.pending&&!isOk(r)&&!C.selected.has(r.key)).length;
  $('cv-count').textContent=`${list.length} de ${C.rows.length} seleccionadas`;
  $('cv-create').disabled=C.busy||!list.length;$('cv-create').textContent=list.length?`Crear playlist en Beatport (${list.length})`:'Crear playlist en Beatport';
  const busy=window.waveDownloads?.busy();$('cv-download').disabled=C.busy||busy||!missing.length;$('cv-download').lastChild.textContent=missing.length?` Descargar ${missing.length} que faltan`:' Descargar';
  $('cv-copy-missing').hidden=!notFound;$('cv-copy-missing').textContent=`Copiar no encontradas (${notFound})`;
}
$('cv-create').addEventListener('click',async()=>{
  const list=chosen();const name=$('cv-name').value.trim();
  if(!name){notice('Ponle un nombre a la playlist.','error',NOTICE);$('cv-name').focus();return;}
  $('cv-create').disabled=true;notice(`Creando «${name}» en Beatport…`,'loading',NOTICE);
  try{const result=await window.wave.bpCreatePlaylist(name,list.map(r=>r.match.id));C.created=result;$('cv-open').hidden=false;
    notice(`Playlist «${result.name}» creada en Beatport con ${result.count} canciones.`,'success',NOTICE);}
  catch(error){notice(err(error),'error',NOTICE);}finally{updateBar();}
});
$('cv-open').addEventListener('click',()=>{if(C.created)window.wave.openBeatport(C.created.url).catch(error=>notice(err(error),'error',NOTICE));});
$('cv-download').addEventListener('click',()=>{const list=chosen().filter(r=>!r.match.owned).map(r=>r.match);if(list.length)window.waveDownloads.start(list).finally(updateBar);});
$('cv-copy-missing').addEventListener('click',()=>{
  const missing=C.rows.filter(r=>!r.pending&&!isOk(r)&&!C.selected.has(r.key));
  const text=[`# ${C.source.title} — no pasadas a Beatport`,'',`${C.source.service}: ${$('cv-url').value.trim()}`,'',...missing.map(r=>`${r.index}. ${r.original}${r.match?' *':''}`),'','`*` = había una coincidencia dudosa (otra pista u otro remix).'].join('\n');
  const area=element('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();
  const ok=document.execCommand('copy');area.remove();notice(ok?`${missing.length} canciones copiadas al portapapeles.`:'No se pudo copiar.',ok?'success':'error',NOTICE);
});
window.wave.onDownload(event=>{if(event.type==='start'||event.type==='item')updateBar();});
})();
