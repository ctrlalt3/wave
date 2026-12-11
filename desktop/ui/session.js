// Sección Sesión: carpetas de este Mac, lo que hay en el servidor y su historial.
let sessionTab='local',sessionLocalData=[],sessionServerData=null,sessionEvents=[],sessionFolders=[],sessionWasSyncing=false;
const sessionChosen=new Set(),sessionPicked=new Set();
const sessionSay=(value,type='error')=>notice(value,type,'session-notice');
const plural=(n,one,many)=>`${n.toLocaleString('es-ES')} ${n===1?one:many}`;

function sessionNote(s){
  const p=s.progress;
  if(p)return `${{scan:'Leyendo la carpeta',upload:'Subiendo al servidor',download:'Bajando a este Mac'}[p.phase]}: ${p.done} de ${p.total} · ${p.name}`;
  if(!s.available)return 'En pausa: no encuentro la carpeta. ¿Está conectado el disco?';
  if(s.failed)return `${plural(s.failed,'archivo no se pudo copiar','archivos no se pudieron copiar')} (${s.error}). Wave lo vuelve a intentar solo.`;
  if(s.deletions)return `${plural(s.deletions,'borrado espera','borrados esperan')} tu confirmación. Ve a Ajustes y pulsa «Revisar borrados».`;
  return s.synced?`Al día · ${s.path}`:`Pendiente de copiar al servidor · ${s.path}`;
}
function renderSessionFolders(){
  $('session-list').replaceChildren(...sessionFolders.map(s=>{
    const row=element('li'),text=element('div');row.dataset.paused=!s.available;row.title=s.path;
    text.append(element('strong',s.name),element('small',sessionNote(s)));
    if(s.progress){const bar=element('progress');bar.max=s.progress.total;bar.value=s.progress.done;bar.setAttribute('aria-label',`Avance de ${s.name}`);text.append(bar);}
    const remove=action('Quitar',async()=>{try{sessionFolders=await window.wave.sessionRemove(s.id);sessionSay(`«${s.name}» ya no se sincroniza. No se ha borrado nada.`,'success');await loadSession();}catch(error){sessionSay(error);}});
    remove.setAttribute('aria-label',`Quitar ${s.name}`);row.append(text,remove);return row;
  }));
}
function playSession(list,track,which){
  playbackQueue=list;playbackSource=which;playTrack(track,which,true);
}
function songTrack(file,folder){const name=file.path.split('/').pop();return {id:file.id,url:file.url,name:name.replace(/\.[^.]+$/,''),filename:name,artist:'',folder,relPath:file.relPath||file.path};}
const shownFolder=full=>full.replace(/^sesion\/?/,'')||'Sin carpeta';
const parentFolder=full=>full.slice(0,full.lastIndexOf('/'));
const byPath=(a,b)=>collate(a.full,b.full);
// Carpeta abierta en las columnas de cada pestaña.
const sessionOpen={local:'sesion',server:'sesion'};
// Gestor de archivos: una columna por nivel, como en la biblioteca.
// `pick(carpeta, canciones)` y `check(canción)` devuelven el control de selección de cada fila.
function sessionColumns(box,pane,folders,tracks,{which,pick,check,extra,note}){
  const all=new Set();
  for(let path of [...folders,...tracks.map(t=>parentFolder(t.full))])for(;path.includes('/');path=parentFolder(path))all.add(path);
  while(sessionOpen[pane]!=='sesion'&&!all.has(sessionOpen[pane]))sessionOpen[pane]=parentFolder(sessionOpen[pane])||'sesion';
  const open=sessionOpen[pane],parts=open.split('/'),paths=parts.map((_,i)=>parts.slice(0,i+1).join('/'));
  // Al repintar se conservan el desplazamiento de cada columna y el foco.
  const tops=new Map([...box.children].map(c=>[c.dataset.path,c.scrollTop])),focus=box.contains(document.activeElement)?document.activeElement.dataset.key:null;
  const keyed=(node,key)=>{node.dataset.key=key;return node;};
  box.replaceChildren(...paths.map(path=>{
    const column=element('div',undefined,'finder-column');column.dataset.path=path;column.append(element('h3',path==='sesion'?'Sesión':path.split('/').pop()));
    if(note?.(path))column.append(element('p',note(path),'column-empty'));
    for(const folder of [...all].filter(f=>parentFolder(f)===path).sort(collate)){
      const inside=tracks.filter(t=>t.full.startsWith(folder+'/'));
      const button=keyed(action(undefined,()=>{sessionOpen[pane]=folder;pane==='local'?renderSessionLocal():renderSessionServer();},'column-folder'),folder);
      button.append(icon('folder'),element('span',folder.split('/').pop()),element('small',String(inside.length)),icon('arrow-right'));
      button.title=folder.split('/').pop();button.classList.toggle('active',open===folder||open.startsWith(folder+'/'));
      column.append(columnRow(keyed(pick(folder,inside),'pick:'+folder),button));
    }
    for(const track of tracks.filter(t=>parentFolder(t.full)===path)){
      const button=keyed(action(undefined,()=>playSession(tracks,track,which),'column-track'),track.full);
      button.dataset.id=track.id;button.title=track.filename;button.classList.toggle('playing',playing?.id===track.id);
      button.append(coverNode(track,which),columnName(track),...(extra?[extra(track)]:[]));
      column.append(columnRow(...(check?[keyed(check(track),'pick:'+track.full)]:[]),button));
    }
    if(column.childElementCount===1)column.append(element('p','Carpeta vacía','column-empty'));
    return column;
  }));
  for(const column of box.children)column.scrollTop=tops.get(column.dataset.path)||0;
  box.scrollLeft=box.scrollWidth;
  if(focus)box.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus({preventScroll:true});
}
function selector(type,label,checked,change){
  const input=element('input');input.type=type;input.checked=checked;input.setAttribute('aria-label',label);input.title=label;
  input.addEventListener('change',()=>change(input.checked));return input;
}
// Carpetas del Mac donde se puede copiar: cada carpeta de sesión y sus subcarpetas.
const destinations=data=>data.filter(s=>s.available).flatMap(s=>['',...s.folders].map(rel=>({value:JSON.stringify([s.id,rel]),label:rel?`${s.name}/${rel}`:s.name,path:`sesion/${s.name}${rel?`/${rel}`:''}`})));
function addedText(done){return [done.added.length?`${plural(done.added.length,'canción añadida','canciones añadidas')}.`:'',done.skipped.length?`${plural(done.skipped.length,'ya estaba','ya estaban')} en la carpeta.`:'',done.failed.length?`No se pudo copiar ${done.failed.map(f=>`${f.name} (${f.error})`).join(', ')}.`:''].filter(Boolean).join(' ')||'No había canciones que copiar.';}
function updateNewFolderHint(){
  const option=$('session-dest').selectedOptions[0];
  $('session-new-where').textContent=option?`Se crea dentro de «${option.textContent}».`:'Se crea en tu carpeta Música.';
}

function renderSessionLocal(){
  const dest=$('session-dest'),chosen=dest.value,places=destinations(sessionLocalData);
  const files=[],folders=[];
  for(const s of sessionLocalData.filter(s=>s.available)){
    folders.push(...['',...s.folders].map(f=>f?`sesion/${s.name}/${f}`:`sesion/${s.name}`));
    files.push(...s.files.map(f=>({...f,full:`sesion/${s.name}/${f.path}`,relPath:`sesion/${s.name}/${f.path}`})));
  }
  dest.replaceChildren(...places.map(d=>{const option=element('option',d.label);option.value=d.value;return option;}));
  if([...dest.options].some(o=>o.value===chosen))dest.value=chosen;
  $('session-add-songs').disabled=dest.disabled=!dest.options.length;updateNewFolderHint();
  const tracks=files.sort(byPath).map(f=>({...songTrack(f,shownFolder(parentFolder(f.full))),full:f.full}));
  sessionColumns($('session-local'),'local',folders,tracks,{which:'session',pick:folder=>{
    const value=places.find(d=>d.path===folder)?.value;
    const radio=selector('radio',`Elegir la carpeta ${folder.split('/').pop()}`,value===dest.value,()=>{dest.value=value;updateNewFolderHint();});
    radio.name='session-folder';radio.value=value;return radio;
  },check:track=>selector('checkbox',`Seleccionar ${track.name} para copiar`,sessionPicked.has(track.id),on=>{on?sessionPicked.add(track.id):sessionPicked.delete(track.id);updateCopyButton();})});
  for(const id of sessionPicked)if(!tracks.some(t=>t.id===id))sessionPicked.delete(id);
  updateCopyButton();
  $('session-local').hidden=!folders.length;
  const paused=sessionLocalData.filter(s=>!s.available).map(s=>s.name);
  $('session-local-empty').hidden=Boolean(folders.length);
  $('session-local-empty').textContent=paused.length?`No encuentro ${paused.join(', ')}. Conecta el disco y pulsa «Actualizar».`:'Aún no tienes carpetas de sesión. Escribe un nombre y pulsa «Crear carpeta», o usa «Añadir carpeta…» si ya la tienes en el Mac.';
}
function updateCopyButton(){
  $('session-copy').disabled=!sessionPicked.size;
  $('session-copy').textContent=sessionPicked.size?`Copiar ${plural(sessionPicked.size,'canción','canciones')} a otra carpeta…`:'Copiar a otra carpeta…';
}
const STATUS={new:'Nueva',changed:'Versión nueva',queued:'Pendiente de bajar',here:'En este Mac',deleted:'Borrada de este Mac',paused:'Disco desconectado',unlinked:'Solo en el servidor'};
const isNew=f=>f.status==='new'||f.status==='changed';
// Las sueltas en la raíz de Sesión no tienen carpeta donde guardarse.
const canDownload=f=>isNew(f)||(f.status==='unlinked'&&f.path.split('/').length>2);
function updateDownloadButton(){
  $('session-download').disabled=!sessionChosen.size;
  $('session-download').textContent=sessionChosen.size?`Bajar ${plural(sessionChosen.size,'canción','canciones')} a este Mac`:'Bajar a este Mac';
}
function renderSessionServer(){
  const parent=$('session-parent'),chosen=parent.value,data=sessionServerData;
  const ready=data&&!data.problem;
  const folders=ready?data.folders.filter(f=>f!=='sesion'):[];
  parent.replaceChildren(...['sesion',...[...folders].sort(collate)].map(f=>{const option=element('option',f==='sesion'?'Sesión':shownFolder(f));option.value=f;return option;}));
  if([...parent.options].some(o=>o.value===chosen))parent.value=chosen;
  const files=ready?data.files.map(f=>({...f,full:f.path,relPath:f.path})):[];
  for(const path of sessionChosen)if(!files.some(f=>f.path===path&&canDownload(f)))sessionChosen.delete(path);
  const tracks=files.sort(byPath).map(f=>({...songTrack(f,shownFolder(parentFolder(f.full))),full:f.full,status:f.status,path:f.path}));
  const choose=(list,on)=>{for(const t of list)on?sessionChosen.add(t.path):sessionChosen.delete(t.path);renderSessionServer();};
  sessionColumns($('session-server'),'server',folders,tracks,{which:'server',
    pick:(folder,inside)=>{
      const wanted=inside.filter(canDownload),picked=wanted.filter(t=>sessionChosen.has(t.path)).length;
      const box=selector('checkbox',`Seleccionar la carpeta ${folder.split('/').pop()}`,picked>0&&picked===wanted.length,on=>choose(wanted,on));
      box.indeterminate=picked>0&&picked<wanted.length;box.disabled=!wanted.length;if(!wanted.length)box.title='No hay nada que bajar en esta carpeta';return box;
    },
    check:track=>{
      if(!canDownload(track))return element('i',undefined,'session-nocheck');
      return selector('checkbox',`Seleccionar ${track.name} para bajar`,sessionChosen.has(track.path),on=>choose([track],on));
    },
    extra:track=>{const status=element('small',STATUS[track.status]);status.dataset.status=track.status;return status;}
  });
  const any=folders.length||tracks.length;
  $('session-server').hidden=!any;$('session-server-empty').hidden=Boolean(any);
  $('session-server-empty').textContent=!data?'Consultando el servidor…':data.problem||'No hay nada en la sesión del servidor todavía.';
  $('session-select-new').disabled=!files.some(isNew);updateDownloadButton();
}
function eventDate(ts){const date=new Date(typeof ts==='number'&&ts<1e12?ts*1000:ts);return Number.isNaN(date.getTime())?'':date.toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short'});}
function renderSessionHistory(problem){
  $('session-history').replaceChildren(...sessionEvents.map(e=>{
    const row=element('li'),added=e.action==='added';
    row.append(element('span',`${added?'Llegó':'Se fue'}: ${shownFolder(e.path)}`),element('small',[eventDate(e.ts),e.device].filter(Boolean).join(' · ')));
    if(!added){const restore=action('Restaurar',async()=>{restore.disabled=true;try{const done=await window.wave.sessionRestore(e.id);sessionSay(`Restaurada en el servidor como ${shownFolder(done.path)}.`,'success');await loadSessionHistory();}catch(error){restore.disabled=false;sessionSay(error);}});restore.setAttribute('aria-label',`Restaurar ${e.path}`);row.append(restore);}
    return row;
  }));
  $('session-history-empty').hidden=Boolean(sessionEvents.length)&&!problem;
  $('session-history-empty').textContent=problem||'Todavía no hay cambios.';
}
async function loadSessionHistory(older=false){
  try{
    const result=await window.wave.sessionHistory(older?sessionEvents.at(-1)?.id:undefined);
    if(!result.problem)sessionEvents=older?[...sessionEvents,...result.events]:result.events;else if(!older)sessionEvents=[];
    renderSessionHistory(result.problem);$('session-more').hidden=Boolean(result.problem)||result.events.length<100;
  }catch(error){sessionSay(error);}
}
async function loadSessionFolders(){try{sessionFolders=await window.wave.sessionList();renderSessionFolders();}catch(error){sessionSay(error);}}
// La parte del Mac se pinta primero: no depende del servidor.
async function loadSession(){
  await loadSessionFolders();
  try{sessionLocalData=await window.wave.sessionLocal();renderSessionLocal();}catch(error){sessionSay(error);}
  if(sessionTab==='history')return loadSessionHistory();
  try{sessionServerData=await window.wave.sessionServer();}catch(error){sessionServerData={problem:String(error.message||error)};}
  renderSessionServer();
}
function renderSessionSync(v){
  if(!v)return;$('session-sync').dataset.state=v.state;
  $('session-sync').querySelector('span').textContent=v.lastSync?`${v.message} · Última vez: ${ago(v.lastSync)}`:v.message;
}
for(const button of document.querySelectorAll('[data-session-tab]'))button.addEventListener('click',()=>{
  sessionTab=button.dataset.sessionTab;
  for(const other of document.querySelectorAll('[data-session-tab]')){other.classList.toggle('active',other===button);other.setAttribute('aria-pressed',String(other===button));}
  for(const pane of document.querySelectorAll('[data-session-pane]'))pane.hidden=pane.dataset.sessionPane!==sessionTab;
  loadSession();
});
$('session-add').addEventListener('click',async()=>{
  const button=$('session-add');button.disabled=true;sessionSay('');
  try{
    const before=new Set(sessionFolders.map(s=>s.id));sessionFolders=await window.wave.sessionAdd();renderSessionFolders();
    const added=sessionFolders.filter(s=>!before.has(s.id)).map(s=>`«${s.name}»`);
    if(added.length)sessionSay(`Añadida ${added.join(', ')}. Verás el avance de la copia debajo; con muchas canciones tarda un rato.`,'success');
    await loadSession();
  }catch(error){sessionSay(error);await loadSession();}
  finally{button.disabled=false;}
});
$('session-refresh').addEventListener('click',async()=>{sessionSay('');try{renderSessionSync(await window.wave.syncNow());await loadSession();}catch(error){sessionSay(error);}});
$('session-add-songs').addEventListener('click',async()=>{
  try{
    const done=await window.wave.sessionAddSongs(...JSON.parse($('session-dest').value));if(!done)return;
    sessionSay(addedText(done),done.failed.length?'error':'success');await loadSession();
  }catch(error){sessionSay(error);}
});
$('session-copy').addEventListener('click',()=>{
  const ids=[...sessionPicked],first=sessionLocalData.flatMap(s=>s.files).find(f=>f.id===ids[0]);
  openSessionPicker({which:'session',ids,name:first?.path.split('/').pop()});
});
$('session-select-new').addEventListener('click',()=>{for(const f of sessionServerData?.files||[])if(isNew(f))sessionChosen.add(f.path);renderSessionServer();});
$('session-download').addEventListener('click',async()=>{
  try{const count=await window.wave.sessionDownload([...sessionChosen]);if(!count)return;sessionChosen.clear();sessionSay(`Bajando ${plural(count,'canción','canciones')}.`,'success');await loadSession();}catch(error){sessionSay(error);}
});
$('session-folder-form').addEventListener('submit',async event=>{
  event.preventDefault();
  try{
    const name=$('session-folder-name').value.trim(),done=await window.wave.sessionCreateFolder($('session-parent').value,name);
    $('session-folder-name').value='';
    sessionSay(done.problem?`«${name}» se ha creado en este Mac, pero no en el servidor. ${done.problem}`:`Carpeta «${name}» creada.`,done.problem?'error':'success');
    await loadSession();
  }catch(error){sessionSay(error);}
});
$('session-dest').addEventListener('change',()=>{updateNewFolderHint();renderSessionLocal();});
$('session-new-form').addEventListener('submit',async event=>{
  event.preventDefault();sessionSay('');
  try{
    const name=$('session-new-name').value.trim(),chosen=destinations(sessionLocalData).find(d=>d.value===$('session-dest').value);
    let value,problem;
    if(chosen){({problem}=await window.wave.sessionCreateFolder(chosen.path,name));const [id,rel]=JSON.parse(chosen.value);value=JSON.stringify([id,rel?`${rel}/${name}`:name]);}
    else value=JSON.stringify([await window.wave.sessionNewRoot(name),'']);
    $('session-new-name').value='';
    sessionSay(problem?`«${name}» se ha creado en este Mac, pero no en el servidor. ${problem}`:`Carpeta «${name}» creada.`,problem?'error':'success');
    await loadSession();
    // La carpeta nueva queda elegida para añadirle canciones.
    if([...$('session-dest').options].some(o=>o.value===value))$('session-dest').value=value;renderSessionLocal();
  }catch(error){sessionSay(error);}
});

// Selector «Añadir a Sesión», abierto desde la biblioteca. `pick`: {which, ids} o {which, folder}.
let sendPick=null,sendDestinations=[];
function sendTarget(){
  const typed=$('send-new').value.trim();
  const chosen=sendDestinations.find(d=>d.value===document.querySelector('input[name=send-dest]:checked')?.value);
  // Una playlist llega como carpeta con su nombre, salvo que el destino ya se llame igual.
  const last=chosen?chosen.label.split('/').pop():typed;
  const sub=chosen&&typed?typed:sendPick.folder&&last!==sendPick.name?sendPick.name:'';
  return {chosen,typed,sub};
}
function renderSendTarget(){
  const {chosen,typed,sub}=sendTarget(),first=!sendDestinations.length;
  const bad=/[\/\\]/.test(typed)||typed.startsWith('.');
  const where=[chosen?chosen.label:typed,sub].filter(Boolean).join('/');
  $('send-path').textContent=bad?'El nombre no puede llevar barras ni empezar por punto.':where?`Se copiará en «${where}» y se subirá al servidor.${first?' La carpeta se crea en tu carpeta Música.':''}`:'';
  $('send-confirm').disabled=bad||!where||(!first&&!chosen)||$('send-new').disabled;
}
async function openSessionPicker(pick){
  try{
    const data=await window.wave.sessionLocal();
    sendPick=pick;sendDestinations=destinations(data);
    const first=!data.length,paused=!first&&!sendDestinations.length;
    $('send-what').textContent=pick.folder?`Playlist «${pick.name}»`:pick.ids.length===1?`«${pick.name}»`:plural(pick.ids.length,'canción','canciones');
    let last=null;try{last=localStorage.getItem('wave_session_dest');}catch{}
    const selectedValue=sendDestinations.some(d=>d.value===last)?last:sendDestinations[0]?.value;
    $('send-list').replaceChildren(...sendDestinations.map(d=>{
      const row=element('label'),radio=element('input');radio.type='radio';radio.name='send-dest';radio.value=d.value;radio.checked=d.value===selectedValue;
      const depth=d.label.split('/').length-1;row.style.setProperty('--depth',depth);row.title=d.label;
      row.append(radio,icon('folder'),element('span',d.label.split('/').pop()));return row;
    }));
    $('send-dests').hidden=!sendDestinations.length;
    $('send-new-label').textContent=first?'Nombre de tu primera carpeta de Sesión':'Nueva carpeta dentro de la elegida (opcional)';
    $('send-new').value=first?'Sesión':'';$('send-new').disabled=paused;
    $('send-choose').hidden=!first;
    $('send-error').textContent=paused?'No encuentro tus carpetas de Sesión. Conecta el disco y vuelve a probar.':'';
    renderSendTarget();$('send-dialog').showModal();
    $('send-list').querySelector('input:checked')?.scrollIntoView({block:'nearest'});
  }catch(error){notice(error);}
}
$('send-list').addEventListener('change',renderSendTarget);$('send-new').addEventListener('input',renderSendTarget);
$('send-cancel').addEventListener('click',()=>$('send-dialog').close());
$('send-choose').addEventListener('click',async()=>{
  try{const pick=sendPick;if(!(await window.wave.sessionAdd()).length)return;$('send-dialog').close();await openSessionPicker(pick);}
  catch(error){$('send-error').textContent=ipcMessage(error);}
});
$('send-form').addEventListener('submit',async event=>{
  event.preventDefault();const {chosen,typed,sub}=sendTarget(),{which,ids,folder}=sendPick,button=$('send-confirm');
  button.disabled=true;$('send-error').textContent='';
  try{
    const [id,rel]=chosen?JSON.parse(chosen.value):[await window.wave.sessionNewRoot(typed),''];
    const target=[rel,sub].filter(Boolean).join('/');
    $('send-dialog').close();sessionSay(which==='server'?'Descargando del servidor y copiando a Sesión…':'Copiando a Sesión…','loading');
    const done=await window.wave.sessionAddSongs(id,target,folder?{which,folder}:{which,ids});
    try{localStorage.setItem('wave_session_dest',chosen?chosen.value:JSON.stringify([id,'']));}catch{}
    sessionSay(addedText(done),done.failed.length?'error':'success');
    if(which==='session'&&!done.failed.length)sessionPicked.clear();
    if(source==='session')await loadSession();
  }catch(error){if($('send-dialog').open){$('send-error').textContent=ipcMessage(error);button.disabled=false;}else sessionSay(error);}
});
$('session-more').addEventListener('click',()=>loadSessionHistory(true));
window.addEventListener('wave-source',event=>{if(event.detail==='session')loadSession();});
window.wave.onSessionProgress(progress=>{for(const s of sessionFolders)s.progress=progress?.id===s.id?progress:null;renderSessionFolders();});
// Al terminar una sincronización se vuelven a leer las listas.
window.wave.onSyncStatus(v=>{
  renderSessionSync(v);const syncing=v.state==='syncing';
  if(sessionWasSyncing&&!syncing&&source==='session')loadSession();
  sessionWasSyncing=syncing;
});
window.wave.syncStatus().then(renderSessionSync).catch(()=>{});
audio.addEventListener('play',()=>{for(const row of document.querySelectorAll('#session .column-track'))row.classList.toggle('playing',row.dataset.id===playing?.id);});
