// Playlists ligadas del servidor (Descargas) y aviso de canciones nuevas.
// Usa los helpers globales de app.js ($, element, action, toast, notice, libraries).
(()=>{
const INTERVALS=[[15,'Cada 15 minutos'],[60,'Cada hora'],[180,'Cada 3 horas'],[360,'Cada 6 horas'],[720,'Cada 12 horas'],[1440,'Cada día'],[10080,'Cada semana']];
const pending=new Map(); // carpeta -> {last: last_sync anterior, until}, mientras dura «Actualizar ahora»
const PENDING_MS=11*60000; // el servidor corta la descarga a los 10 min
const warned=new Set();
let request=0,waiting=null;
const clean=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');
const visible=()=>!$('downloads').hidden&&!$('dl-linked-pane').hidden;
const songsText=n=>n===1?'1 canción nueva':`${n} canciones nuevas`;
function until(seconds){
  const m=Math.round((seconds*1000-Date.now())/60000);
  if(m<1)return 'en breve';if(m<60)return `en ${m} min`;if(m<48*60)return `en ${Math.round(m/60)} h`;return `en ${Math.round(m/1440)} días`;
}
function describe(item){
  const last=item.last_sync?`Revisada ${ago(item.last_sync*1000)}`+(item.last_status==='error'?', con error':item.last_new?`, ${songsText(item.last_new)}`:', sin novedades'):'Aún sin revisar';
  const next=item.paused?'En pausa':item.next_sync==null?'':`Próxima revisión ${until(item.next_sync)}`;
  return [last,next].filter(Boolean).join(' · ');
}
function row(item){
  const li=element('li',undefined,'ln-row');li.dataset.folder=item.folder;
  const text=element('div',undefined,'ln-text');
  text.append(element('strong',item.folder),element('span',item.url.replace(/^https?:\/\/(www\.)?/,'')),element('span',pending.has(item.folder)?'Actualizando…':describe(item),'ln-when'));
  if(item.last_error)text.append(element('span',(item.failures>=3?`Ha fallado ${item.failures} veces seguidas. `:'No se pudo actualizar. ')+item.last_error.trim().split('\n').pop().slice(0,200),'ln-error'));
  if(item.partial)text.append(element('span','Spotify solo muestra las 100 primeras canciones. Conecta tu cuenta de Spotify para seguir la lista entera.'));
  const listing=(kind,title,lines)=>{
    if(!lines?.length)return;
    const details=element('details',undefined,kind),list=element('ul');for(const line of lines)list.append(element('li',line));
    details.append(element('summary',`${title} (${lines.length})`),list);text.append(details);
  };
  listing('ln-missing','Sin descargar',item.unmatched?.map(song=>`${song.title}. ${song.reason}`));
  listing('ln-removed','Ya no está en la fuente',item.removed);
  const controls=element('div',undefined,'ln-controls');
  const select=element('select');select.setAttribute('aria-label',`Cada cuánto se revisa ${item.folder}`);
  const options=INTERVALS.some(([v])=>v===item.interval_minutes)?INTERVALS:[...INTERVALS,[item.interval_minutes,`Cada ${item.interval_minutes} minutos`]];
  for(const [value,label] of options){const option=element('option',label);option.value=value;select.append(option);}
  select.value=item.interval_minutes;
  select.addEventListener('change',()=>change(()=>window.wave.sourceConfigure(item.folder,{interval_minutes:Number(select.value)}),select));
  const pause=action(item.paused?'Reanudar':'Pausar',()=>change(()=>window.wave.sourceConfigure(item.folder,{paused:!item.paused}),pause),'ln-pause');
  const now=action('Actualizar ahora',()=>change(async()=>{await window.wave.sourceRefresh(item.folder);pending.set(item.folder,{last:item.last_sync,until:Date.now()+PENDING_MS});wait();},now),'ln-now');
  now.disabled=pending.has(item.folder);
  for(const [button,label] of [[pause,pause.textContent],[now,now.textContent]])button.setAttribute('aria-label',`${label}: ${item.folder}`);
  controls.append(select,pause,now);li.append(text,controls);return li;
}
async function change(run,control){
  control.disabled=true;
  try{await run();}catch(error){notice(error,'error','dl-notice');}
  await load();
}
async function load(){
  const mine=++request;
  for(const [folder,{until}] of pending)if(Date.now()>until)pending.delete(folder);
  if(!$('ln-list').children.length)$('ln-status').textContent='Cargando playlists…';
  try{
    const items=await window.wave.sources();if(mine!==request)return;
    let finished=false;
    for(const item of items)if(pending.has(item.folder)&&item.last_sync!==pending.get(item.folder).last){pending.delete(item.folder);finished=true;}
    if(finished)check();
    // No se repinta con el selector de intervalo en uso: se cerraría y se perdería la elección.
    if(document.activeElement?.matches?.('#ln-list select:enabled'))return;
    const open=new Set([...$('ln-list').querySelectorAll('details[open]')].map(d=>d.closest('li').dataset.folder+'/'+d.className));
    const focused=document.activeElement?.closest?.('#ln-list li');const focus=focused&&[focused.dataset.folder,document.activeElement.className];
    $('ln-list').replaceChildren(...items.map(row));
    for(const li of $('ln-list').children){
      for(const details of li.querySelectorAll('details'))if(open.has(li.dataset.folder+'/'+details.className))details.setAttribute('open','');
      if(focus?.[1]&&li.dataset.folder===focus[0])li.querySelector('.'+focus[1])?.focus();
    }
    $('ln-status').textContent=items.length?'':'El servidor aún no sigue ninguna playlist. En el iPhone, pega en Descargas el enlace de una playlist de Spotify o SoundCloud y aparecerá aquí.';
    $('ln-retry').hidden=true;
  }catch(error){if(mine!==request)return;$('ln-list').replaceChildren();$('ln-status').textContent=clean(error);$('ln-retry').hidden=false;}
}
function wait(){
  clearTimeout(waiting);
  waiting=setTimeout(async()=>{await load();if(pending.size)wait();},3000);
}
// Vuelve a leer lo que ya estaba cargado, sin mover al usuario de donde está.
async function reloadServerLibrary(folders){
  const library=libraries.server;if(!library.loaded)return;
  const generation=serverGeneration,data=await window.wave.serverFolders();
  const all=library.loadedFolders.has('*');
  const stale=all?['*']:[...library.loadedFolders].filter(path=>folders.some(f=>path===f||path.startsWith(f+'/')));
  // Las carpetas borradas en el servidor se olvidan: pedirlas fallaría en cada sondeo.
  const gone=all?[]:stale.filter(path=>!data.folders.some(f=>f.path===path));
  const loaded=await Promise.all(stale.filter(path=>!gone.includes(path)).map(path=>window.wave.serverTracks(path)));
  if(generation!==serverGeneration)return;
  library.folders=data.folders;library.state=data.state;
  for(const path of gone)library.loadedFolders.delete(path);
  if(gone.includes(library.path))library.path='';
  if(all)library.tracks=loaded[0];
  else library.tracks=[...library.tracks.filter(track=>!stale.includes(track.folderPath)),...loaded.flat()];
  if(source==='server')renderLibrary();
}
let checking=false;
async function check(){
  if(checking)return;checking=true;
  try{
    const {server}=await window.wave.state();const key='wave_sources_since:'+server;
    const since=localStorage.getItem(key);
    // La primera vez solo se anota la hora del servidor: no se avisa del historial antiguo.
    const data=await window.wave.sourceChanges(since??1e12);
    if(data.server!==server)return;
    const added=new Map();for(const c of data.changes)added.set(c.folder,(added.get(c.folder)||0)+c.new_count);
    if(added.size)await reloadServerLibrary([...added.keys()]);
    for(const [folder,count] of added)toast(`${songsText(count)} en ${folder}`,'success','new:'+folder);
    for(const {folder,failures} of data.failing)if(!warned.has(folder)){warned.add(folder);toast(`${folder} lleva ${failures} intentos sin actualizarse. Mira el motivo en Descargas, Playlists ligadas.`,'error','failing:'+folder);}
    localStorage.setItem(key,data.now);
    if(visible()&&!$('ln-list').contains(document.activeElement))await load();
  }catch{ /* Sin servidor o con uno antiguo: se reintenta en el siguiente sondeo. */ }
  finally{checking=false;}
}
window.addEventListener('wave-linked',load);
window.addEventListener('wave-source',event=>{if(event.detail==='downloads'&&!$('dl-linked-pane').hidden)load();});
$('ln-retry').addEventListener('click',load);
if(!window.__agentMode)setInterval(()=>{if(!document.hidden)check();},60000);
window.addEventListener('focus',check);
document.addEventListener('DOMContentLoaded',check,{once:true});
})();
