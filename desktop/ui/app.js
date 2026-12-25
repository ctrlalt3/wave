const $ = id => document.getElementById(id);
const audio = $('audio');
const newLibrary = () => ({root:'',folders:[],tracks:[],state:{hidden:[],orders:{}},path:'',all:false,loaded:false,loadedFolders:new Set(),expanded:new Set([''])});
const libraries = {local:newLibrary(),server:newLibrary()};
let source='server', rememberedFolder='', view='advanced', selected=new Set(), tray=[], playing=null, serverGeneration=0, localGeneration=0;
// Operaciones en curso por ámbito: cada control solo se bloquea por su propia operación.
const operations=new Map();
let folderPrefs={defaultFolder:'',recentFolders:[]};
function busy(...scopes){return scopes.some(scope=>(operations.get(scope)||0)>0);}
function opBegin(scope){operations.set(scope,(operations.get(scope)||0)+1);}
function opEnd(scope){operations.set(scope,Math.max(0,(operations.get(scope)||0)-1));}
let sharedLikes={},favoritesOnly=false;
let spotifyState={query:'',offset:0,total:0,next:false},spotifyRequest=0;
function element(tag,text,className) { const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node; }
function icon(name) { const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('aria-hidden','true');const use=document.createElementNS(svg.namespaceURI,'use');use.setAttribute('href',`#i-${name}`);svg.append(use);return svg; }
function action(label,handler,className='') { const button=element('button',label,className);button.type='button';button.addEventListener('click',handler);return button; }
function iconAction(name,label,handler) { const button=action(undefined,handler,'icon-button');button.append(icon(name));button.title=label;button.setAttribute('aria-label',label);return button; }
// Avisos como toasts apilados: no desplazan el contenido. El elemento de aviso de cada sección guarda el texto (oculto).
const toasts=new Map();
function toast(text,type='loading',key='general'){
  const stack=$('toasts');let item=toasts.get(key);
  if(!text){if(item){item.remove();toasts.delete(key);}return;}
  if(!item){item=element('div',undefined,'toast');item.setAttribute('role',type==='error'?'alert':'status');const body=element('span',undefined,'toast-text');const close=iconAction('close','Cerrar aviso',()=>{item.remove();toasts.delete(key);});item.append(element('i',undefined,'toast-dot'),body,close);stack.append(item);toasts.set(key,item);}
  item.className=`toast ${type}`;item.querySelector('.toast-text').textContent=text;clearTimeout(item.timer);
  if(type!=='loading')item.timer=setTimeout(()=>{item.remove();if(toasts.get(key)===item)toasts.delete(key);},type==='error'?9000:4500);
}
function notice(value='',type='error',target='notice') { const text=value?.message!==undefined?value.message:String(value??'');const clean=text.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');const node=$(target);if(node){node.textContent=clean;node.className=`notice ${type}`;}toast(clean,type,target); }
function countText(n) { if(n===null||n===undefined)return 'Abrir para ver'; return `${n.toLocaleString('es-ES')} ${n===1?'canción':'canciones'}`; }
function sizeText(size) { if(!Number.isFinite(size))return '—';return size<1048576?`${Math.round(size/1024)} KB`:`${(size/1048576).toFixed(1)} MB`; }
function durationText(value) { if(!value || !Number.isFinite(value))return '—';return `${Math.floor(value/60)}:${String(Math.floor(value%60)).padStart(2,'0')}`; }
function lib() { return libraries[source]; }
function scope(library) { return library.all?'*':library.path; }
function scopedTracks(library,deep=false) {
  if(library.all||(deep&&!library.path))return library.tracks;
  // Al buscar se incluyen también las subcarpetas de la carpeta abierta.
  return library.tracks.filter(track=>track.folderPath===library.path||(deep&&track.folderPath?.startsWith(library.path+'/')));
}
const collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});const collate=(a,b)=>collator.compare(a??'',b??'');
let visibleCache=null;
function orderedTracks(library,deep=false) {
  const rows=[...scopedTracks(library,deep)];const mode=$('sort').value;
  const order=Object.hasOwn(library.state.orders || {},scope(library))?library.state.orders[scope(library)]:[];
  const rank=new Map((Array.isArray(order)?order:[]).map((p,i)=>[p,i]));
  return rows.sort((a,b)=>{
    if(mode==='manual') { const diff=(rank.get(a.relPath)??Infinity)-(rank.get(b.relPath)??Infinity);if(!Number.isNaN(diff)&&diff!==0)return diff; }
    if(mode==='size')return (b.size||0)-(a.size||0)||collate(a.name,b.name);
    if(mode==='modified')return (b.modified||0)-(a.modified||0)||collate(a.name,b.name);
    if(mode==='duration')return (b.duration||0)-(a.duration||0)||collate(a.name,b.name);
    if(mode==='filename')return collate(a.filename,b.filename);
    if(mode==='folder')return collate(a.folder,b.folder)||collate(a.name,b.name);
    return collate(a.name,b.name)*(mode==='name-desc'?-1:1);
  });
}
function visibleTracks() {
  if(!lib())return [];const query=$('search').value.trim().toLocaleLowerCase();const library=lib();
  // Caché válida solo dentro de la misma tarea y con el mismo estado de vista.
  const key=[source,library.path,library.all,$('sort').value,query,view,favoritesOnly,library.tracks,library.state,library.state.hidden.length,JSON.stringify(library.state.orders?.[scope(library)]||null)];
  if(visibleCache&&visibleCache.key.every((v,i)=>v===key[i]))return visibleCache.result;
  const hidden=new Set(library.state.hidden);
  const result=orderedTracks(lib(),Boolean(query)).filter(track=>(!favoritesOnly||sharedLikes[track.cloudPath||track.relPath])&&(view==='advanced'||!hidden.has(track.relPath))&&(!query||`${track.name} ${track.filename} ${track.artist||''} ${track.folder}`.toLocaleLowerCase().includes(query)));
  visibleCache={key,result};queueMicrotask(()=>{visibleCache=null;});return result;
}
function folderCount(folder,library) { if(folder.count===null||folder.count===undefined)return null;if(view==='advanced')return folder.count;return Math.max(0,folder.count-library.state.hidden.filter(p=>!folder.path||p.startsWith(folder.path+'/')).length); }
function updateSelection() {
  const rows=visibleTracks();$('selection-count').textContent=selected.size?`${selected.size} seleccionadas`:'';$('library').classList.toggle('has-selection',selected.size>0);
  $('session-selected').disabled=!selected.size;$('copy-selected').disabled=!selected.size||busy('paste');$('hide-selected').disabled=!selected.size||busy('edit');$('clear-selection').disabled=!selected.size;
  const allHidden=selected.size>0&&[...selected].every(id=>lib()?.state.hidden.includes(lib().tracks.find(t=>t.id===id)?.relPath));
  $('hide-selected').lastChild.textContent=allHidden?'Mostrar selección':'Ocultar selección';
  $('select-all').checked=rows.length>0&&rows.every(track=>selected.has(track.id));$('select-all').indeterminate=rows.some(track=>selected.has(track.id))&&!$('select-all').checked;
}
function renderTree() {
  const area=$('folder-tree');area.replaceChildren();if(!lib())return;const library=lib();
  const all=action('Todas las canciones',()=>navigate('',true),'tree-node');all.prepend(icon('music'));all.classList.toggle('active',library.all);area.append(all);
  function build(folder,container) {
    const row=element('div',undefined,'tree-row');const children=library.folders.filter(item=>item.parent===folder.path);
    if(children.length) { const toggle=iconAction(library.expanded.has(folder.path)?'down':'next',`Expandir ${folder.name}`,()=>{library.expanded.has(folder.path)?library.expanded.delete(folder.path):library.expanded.add(folder.path);renderTree();});toggle.className='tree-toggle';toggle.setAttribute('aria-expanded',String(library.expanded.has(folder.path)));row.append(toggle); }
    const button=action(undefined,()=>navigate(folder.path),'tree-node');button.draggable=source==='local';button.dataset.folder=folder.path;button.append(icon('folder'),element('span',folder.name),element('small',folderCount(folder,library)??'','tree-count'));button.title=folder.name;button.classList.toggle('active',!library.all&&library.path===folder.path);row.append(button);if(folder.path)row.append(sessionFolderButton(folder));container.append(row);
    if(children.length&&library.expanded.has(folder.path)) { const branch=element('div',undefined,'tree-children');for(const child of children)build(child,branch);container.append(branch); }
  }
  const root=library.folders.find(folder=>folder.path==='');if(root)build(root,area);
}
function renderBreadcrumbs() {
  $('breadcrumbs').replaceChildren();if(!lib())return;const library=lib();const rootName=source==='local'?(library.root.split(/[\\/]/).pop()||'Música del Mac'):'Servidor Wave';
  const root=action(rootName,()=>navigate(''),'breadcrumb');root.classList.toggle('active',!library.path&&!library.all);$('breadcrumbs').append(root);
  const parts=library.all?['Todas las canciones']:library.path.split('/').filter(Boolean);
  parts.forEach((part,index)=>{const path=parts.slice(0,index+1).join('/');$('breadcrumbs').append(element('span','/'));const button=action(part,()=>navigate(library.all?'':path,library.all),'breadcrumb');if(index===parts.length-1)button.classList.add('active');$('breadcrumbs').append(button);});
  $('all-tracks').classList.toggle('active',library.all);$('session-this-folder').hidden=library.all||!library.path;
}
function renderFolders() {
  $('folders').replaceChildren();const childCount=lib()&&!lib().all?lib().folders.filter(item=>item.parent===lib().path).length:0;$('folders-count').textContent=childCount||'';$('folders-toggle').hidden=!childCount;if(!lib()||lib().all)return;
  const query=$('search').value.trim().toLocaleLowerCase();
  for(const folder of lib().folders.filter(item=>item.parent===lib().path&&item.name.toLocaleLowerCase().includes(query))) {
    const button=action(undefined,()=>navigate(folder.path),'folder-card');button.draggable=source==='local';button.dataset.folder=folder.path;const details=element('div',undefined,'folder-details');details.append(element('strong',folder.name),element('small',countText(folderCount(folder,lib()))));button.append(icon('folder'),details);const item=element('div',undefined,'folder-item');item.append(button,sessionFolderButton(folder));$('folders').append(item);
  }
}
// «Añadir a Sesión» desde la biblioteca; el selector vive en session.js.
function sessionFolderButton(folder){const which=source;return iconAction('plus',`Añadir «${folder.name}» a Sesión`,()=>openSessionPicker({which,folder:folder.path,name:folder.name}));}
// «Audio Fidelity»: solo formatos sin pérdida, decidido por la extensión.
function fidelityBadge(track){return /\.(wav|flac)$/i.test(track.filename)?element('span','Audio Fidelity','fidelity-badge'):null;}
// Nombre en las columnas: la etiqueta va debajo para no recortar el título.
function columnName(track){const badge=fidelityBadge(track);if(!badge)return element('span',track.name);const box=element('span',undefined,'column-name');box.append(element('span',track.name),badge);return box;}
function columnRow(...nodes){const row=element('div',undefined,'column-row');row.append(...nodes);return row;}
let trackRowContext={hidden:new Set()};
function trackRow(track) {
  const hidden=trackRowContext.hidden;
    const tr=element('tr',undefined,'track');tr.dataset.id=track.id;tr.draggable=true;tr.classList.toggle('selected',selected.has(track.id));tr.classList.toggle('playing',playing?.source===source&&playing.id===track.id);tr.classList.toggle('is-hidden',hidden.has(track.relPath));
    const selectCell=element('td',undefined,'check-col');const checkbox=element('input');checkbox.type='checkbox';checkbox.checked=selected.has(track.id);checkbox.setAttribute('aria-label',`Seleccionar ${track.name}`);checkbox.addEventListener('change',()=>{checkbox.checked?selected.add(track.id):selected.delete(track.id);tr.classList.toggle('selected',checkbox.checked);updateSelection();});selectCell.append(checkbox);
    const titleCell=element('td');const title=action(undefined,()=>playTrack(track),'song-title');const details=element('span');const byline=element('small',track.artist || track.folder),badge=fidelityBadge(track);if(badge)byline.prepend(badge);details.append(element('strong',track.name),byline);title.append(coverNode(track),icon(playing?.source===source&&playing.id===track.id&&!audio.paused?'pause':'play'),details);titleCell.append(title);if(hidden.has(track.relPath))titleCell.append(element('span','Oculta','hidden-badge'));
    const fileCell=element('td',undefined,'advanced-only file-detail');fileCell.append(element('span',track.filename),element('small',track.folderPath||'Carpeta principal'));
    const detailCell=element('td',source==='local'?sizeText(track.size):durationText(track.duration),'advanced-only');
    const dateCell=element('td',source==='local'?(track.modified?new Date(track.modified).toLocaleDateString('es-ES'):'—'):String(track.playCount||0),'advanced-only');
    const formatCell=element('td',track.format,'advanced-only');
    const actionsCell=element('td',undefined,'actions-col');const actions=element('div',undefined,'row-actions');
    const which=source,toSession=action('Sesión',()=>openSessionPicker({which,ids:[track.id],name:track.name}),'to-session');toSession.prepend(icon('plus'));toSession.title='Añadir a Sesión';toSession.setAttribute('aria-label',`Añadir ${track.name} a Sesión`);actions.append(toSession);
    const liked=Boolean(sharedLikes[track.cloudPath||track.relPath]);const heart=action(undefined,()=>setFavorite(track,source),'like-button');heart.append(icon('heart'));heart.classList.toggle('liked',liked);heart.setAttribute('aria-pressed',String(liked));heart.setAttribute('aria-label','Me gusta: '+track.name);actions.append(heart);
    if($('sort').value==='manual'||view==='advanced') { actions.append(iconAction('up',`Subir ${track.name}`,()=>reorder(track.id,-1)),iconAction('down',`Bajar ${track.name}`,()=>reorder(track.id,1))); }
    actions.append(iconAction(hidden.has(track.relPath)?'eye':'hidden',hidden.has(track.relPath)?`Mostrar ${track.name}`:`Ocultar ${track.name}`,()=>changeHidden([track.id],!hidden.has(track.relPath))));
    if(source==='local'&&view==='advanced')actions.append(iconAction('external',`Mostrar ${track.filename} en Finder`,()=>window.wave.reveal(track.id).catch(error=>notice(error))));for(const button of actions.children)button.disabled=button!==toSession&&busy('edit');actionsCell.append(actions);
    tr.append(selectCell,titleCell,fileCell,detailCell,dateCell,formatCell,actionsCell);
    tr.addEventListener('dragstart',event=>{event.dataTransfer.setData('application/x-wave-order',JSON.stringify({id:track.id,source}));event.dataTransfer.effectAllowed='move';tr.classList.add('dragging');});
    tr.addEventListener('dragend',()=>{document.querySelectorAll('.dragging,.drag-target').forEach(node=>node.classList.remove('dragging','drag-target'));});
    tr.addEventListener('dragover',event=>{if(event.dataTransfer.types.includes('application/x-wave-order')){event.preventDefault();tr.classList.add('drag-target');}});
    tr.addEventListener('dragleave',()=>tr.classList.remove('drag-target'));
    tr.addEventListener('drop',event=>{event.preventDefault();tr.classList.remove('drag-target');try{const value=JSON.parse(event.dataTransfer.getData('application/x-wave-order'));if(value.source===source)reorder(value.id,0,track.id);}catch{notice('No se pudo reordenar esta canción.');}});
  return tr;
}
const trackRows=new VirtualRows({body:$('list'),columns:7,keyOf:track=>track.id,renderRow:trackRow});
// Actualiza solo las filas de la canción que suena y de la anterior, sin reconstruir la tabla.
let lastPlayingRow=null;
function refreshPlayingRows(){const ids=[lastPlayingRow,playing?.source===source?playing.id:null];lastPlayingRow=playing?.source===source?playing.id:null;trackRows.refresh(ids);}
function renderTracks() {
  const positions=window.waveMotion?.captureRows();
  const rows=visibleTracks();const hidden=new Set(lib()?.state.hidden || []);
  $('tracks-table').className=view;$('detail-heading').textContent=source==='local'?'Tamaño':'Duración';$('date-heading').textContent=source==='local'?'Modificado':'Reproducciones';
  trackRowContext={hidden};trackRows.setItems(rows);
  $('table-wrap').hidden=!rows.length;$('view-note').hidden=!rows.length;
  const hiddenCount=scopedTracks(lib()||newLibrary()).filter(track=>hidden.has(track.relPath)).length;
  $('count').textContent=countText(rows.length)+(hiddenCount?` · ${hiddenCount} ${hiddenCount===1?'oculta':'ocultas'}`:'');
  const noFolder=source==='local'&&!libraries.local.loaded;const isEmpty=!rows.length&&!$('folders').childElementCount;
  $('empty').hidden=!isEmpty;$('empty-choose').hidden=!noFolder;$('empty').classList.toggle('inline',!noFolder);
  $('empty-title').textContent=noFolder?'Tu colección, en su sitio.':hiddenCount&&view==='normal'?'Las canciones están ocultas.':$('search').value?'Sin coincidencias.':'Esta carpeta no tiene canciones.';
  $('empty-text').textContent=noFolder?'Abre tu carpeta Música o cualquier otra carpeta del Mac.':hiddenCount&&view==='normal'?'Cambia a la vista avanzada para verlas y volver a mostrarlas.':$('search').value?'Prueba otro nombre o busca en todas las canciones.':'Arrastra canciones aquí desde otra carpeta o pégalas desde la bandeja.';
  updateSelection();syncPlayer();renderBrowser();window.waveMotion?.moveRows(positions);
}
function renderLibrary() {
  if(!lib())return;const local=source==='local';$('library-title').textContent=local?'Música de este Mac':'Servidor Wave';$('library-label').textContent=local?'Biblioteca local':'Biblioteca del servidor';$('folder-label').textContent=local?(lib().root||rememberedFolder||'Elige una carpeta y organiza tu música.'):'Tu biblioteca del servidor, desde la API de Wave.';
  $('choose').hidden=!local;$('default-folder-label').hidden=!local||!libraries.local.loaded;$('default-folder').checked=Boolean(libraries.local.root)&&folderPrefs.defaultFolder===libraries.local.root;renderRecent();$('copy-selected').hidden=!local;$('sort').disabled=busy('edit');$('refresh').disabled=(local&&busy('local-scan'))||(!lib().loaded&&local);
  $('normal-view').classList.toggle('active',view==='normal');$('advanced-view').classList.toggle('active',view==='advanced');$('normal-view').setAttribute('aria-pressed',String(view==='normal'));$('advanced-view').setAttribute('aria-pressed',String(view==='advanced'));
  for(const option of $('sort').options)option.disabled=!local&&['size','modified'].includes(option.value);
  if(!local&&['size','modified'].includes($('sort').value))$('sort').value='manual';
  const category=$('discover-category'),current=category.value;category.replaceChildren();
  for(const folder of lib().folders.filter(f=>f.path)){const option=element('option',folder.path);option.value=folder.path;category.append(option);}if([...category.options].some(o=>o.value===current))category.value=current;
  $('cloud-upload').hidden=!local;$('cloud-upload').disabled=busy('cloud')||!lib().loaded;$('cloud-download').disabled=busy('cloud');$('cloud-cancel').hidden=!busy('cloud');
  renderBreadcrumbs();renderTree();renderFolders();renderTracks();renderTray();renderBrowser();
}
function adoptLocal(result) {
  if(!result)return;const library=libraries.local;library.root=result.folder;library.tracks=result.tracks;library.folders=result.folders;library.state=result.state;library.loaded=Boolean(result.folder);library.loadedFolders=new Set(result.loadedFolders||[]);
  if(!library.folders.some(folder=>folder.path===library.path)){library.path='';library.all=false;}
  if(playing?.source==='local'&&!library.tracks.some(track=>track.id===playing.id)){audio.pause();audio.removeAttribute('src');audio.load();playing=null;resetNow();}selected.clear();
}
function resetNow() { $('now-title').textContent='Nada reproduciéndose';$('now-folder').textContent='Selecciona una canción para empezar'; }
function ipcMessage(error){return String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');}
async function localAction(fn) {
  // Sin salida temprana: una nueva acción sustituye a la anterior y solo se adopta el último resultado.
  const generation=++localGeneration;opBegin('local-scan');notice('Leyendo la carpeta de música…','loading');if(source==='local')renderLibrary();
  try {
    const result=await fn();if(generation!==localGeneration)return;
    if(!result){notice('');return;}
    adoptLocal(result);refreshFolderPrefs();
    const message=result.skipped?`${result.skipped} archivos o carpetas no se pudieron leer.`:!result.tracks.length?`No hay canciones en «${result.folder.split('/').pop()}». Formatos admitidos: MP3, M4A, AAC, WAV, FLAC, OGG, OPUS, AIFF y WEBM.`:'';
    notice(message,result.skipped?'error':'loading');
  }
  catch(error){const text=ipcMessage(error);if(generation===localGeneration&&!/cancelada/.test(text))notice(text);}
  finally{opEnd('local-scan');if(source==='local')renderLibrary();}
}
window.wave.onScanProgress?.(progress=>{if(!busy('local-scan')||progress.done)return;notice(`Leyendo la carpeta de música… ${progress.found.toLocaleString('es-ES')} canciones encontradas`,'loading');});
async function loadServer() {
  const generation=++serverGeneration;notice('Leyendo la biblioteca del servidor…','loading');$('connection').textContent='Conectando al servidor…';
  try { const data=await window.wave.serverFolders();sharedLikes=await window.wave.likes();if(generation!==serverGeneration)return;const library=libraries.server;library.folders=data.folders;library.state=data.state;library.root=data.server;library.tracks=[];library.loadedFolders.clear();library.loaded=true;if(!library.folders.some(folder=>folder.path===library.path))library.path='';$('connection').textContent=showServerSecurity(data.server)?'API del servidor conectada, sin cifrar (http)':'API del servidor conectada';if(source==='server')await navigate(library.path,library.all); }
  catch(error){if(generation!==serverGeneration)return;$('connection').textContent='Servidor no disponible';if(source==='server')notice(error);}
}
// La búsqueda abarca subcarpetas: la primera vez se cargan todas las canciones de la biblioteca.
let searchLoad=null;
function loadForSearch() {
  const library=lib(),current=source;if(!library?.loaded||library.all||searchLoad)return;
  if(current==='server'?library.loadedFolders.has('*'):current==='local'?library.folders.every(folder=>library.loadedFolders.has(folder.path)):true)return;
  notice('Buscando en todas las subcarpetas…','loading');
  searchLoad=(async()=>{
    try{
      if(current==='server'){const generation=serverGeneration;const tracks=await window.wave.serverTracks('*');if(generation!==serverGeneration)return;library.tracks=tracks;for(const folder of library.folders)library.loadedFolders.add(folder.path);library.loadedFolders.add('*');}
      else{const generation=localGeneration;opBegin('local-scan');try{const result=await window.wave.localAll();if(generation!==localGeneration||library.root!==result.folder)return;library.tracks=result.tracks;library.folders=result.folders;library.state=result.state;library.loadedFolders=new Set(result.loadedFolders||[]);}finally{opEnd('local-scan');}}
      if(source===current){notice('');renderLibrary();}
    }catch(error){const text=ipcMessage(error);if(source===current&&!/cancelada/.test(text))notice(text);}
    finally{searchLoad=null;}
  })();
}
async function navigate(path,all=false) {
  if(!lib())return;beginNavigation();songOpen=false;$('song-view').hidden=true;$('library').hidden=false;const library=lib();library.path=path;library.all=all;selected.clear();notice('');
  const parts=path.split('/');library.expanded.add('');for(let i=1;i<=parts.length;i++)library.expanded.add(parts.slice(0,i).join('/'));renderLibrary();recordNavigation();
  if(source==='local'&&library.loaded&&(all?library.folders.some(folder=>!library.loadedFolders.has(folder.path)):!library.loadedFolders.has(path))) {
    // Carga bajo demanda: solo la carpeta abierta, o todo cuando se pide «Todas las canciones».
    const generation=localGeneration;opBegin('local-scan');notice(all?'Leyendo toda la biblioteca…':'Leyendo la carpeta…','loading');
    try{const result=all?await window.wave.localAll():await window.wave.localFolder(path);if(generation!==localGeneration||libraries.local.root!==result.folder)return;
      library.tracks=result.tracks;library.folders=result.folders;library.state=result.state;library.loadedFolders=new Set(result.loadedFolders||[]);
      if(source==='local'&&library.path===path&&library.all===all){notice(result.skipped?`${result.skipped} archivos o carpetas no se pudieron leer.`:'',result.skipped?'error':'loading');renderLibrary();}}
    catch(error){const text=ipcMessage(error);if(source==='local'&&!/cancelada/.test(text))notice(text);}
    finally{opEnd('local-scan');if(source==='local')renderLibrary();}
  }
  if(source==='server'&&library.loaded&&(all||path)&&!library.loadedFolders.has(all?'*':path)) {
    const requested=all?'*':path;const generation=serverGeneration;notice('Cargando canciones…','loading');
    try { const tracks=await window.wave.serverTracks(requested);if(generation!==serverGeneration)return;if(all){library.tracks=tracks;for(const folder of library.folders)library.loadedFolders.add(folder.path);}else library.tracks=[...library.tracks.filter(track=>track.folderPath!==path),...tracks];library.loadedFolders.add(requested);if(source==='server'&&scope(library)===requested){notice('');renderLibrary();} }
    catch(error){if(source==='server')notice(error);}
  }
}
async function changeHidden(ids,hidden) {
  if(!lib()||busy('edit'))return;const which=source;const library=lib();const paths=ids.map(id=>library.tracks.find(track=>track.id===id)?.relPath).filter(Boolean);if(!paths.length)return;
  opBegin('edit');notice('Guardando cambios…','loading');renderLibrary();
  try{library.state=await window.wave.editState(which,{action:'hidden',paths,hidden});selected.clear();notice(hidden?'Canciones ocultas. Puedes recuperarlas desde la vista avanzada.':'Canciones visibles de nuevo.','success');}
  catch(error){notice(error);}finally{opEnd('edit');if(source===which)renderLibrary();}
}
async function reorder(id,delta,targetId) {
  if(!lib()||busy('edit'))return;const which=source;const library=lib();const ordered=orderedTracks(library);const from=ordered.findIndex(track=>track.id===id);if(from<0)return;
  const visible=visibleTracks();const visibleFrom=visible.findIndex(track=>track.id===id);const neighbor=targetId||visible[visibleFrom+delta]?.id;
  let to=neighbor?ordered.findIndex(track=>track.id===neighbor):-1;if(to<0||to>=ordered.length||to===from)return;
  const [moving]=ordered.splice(from,1);ordered.splice(to,0,moving);opBegin('edit');notice('Guardando el orden…','loading');renderLibrary();
  try { library.state=await window.wave.editState(which,{action:'order',scope:scope(library),paths:ordered.map(track=>track.relPath)});$('sort').value='manual';notice('Orden guardado en la biblioteca.','success'); }
  catch(error){notice(error);}finally{opEnd('edit');if(source===which)renderLibrary();}
}
let playbackQueue=[], playbackSource='server', shuffle=false, repeat=false;
async function playTrack(track, which=source, keepQueue=false) {
  if(!track)return;
  if(playing?.source===which&&playing.id===track.id&&audio.src){togglePlayback();return;}
  if(!keepQueue){playbackQueue=visibleTracks();playbackSource=which;}
  playing={source:which,id:track.id,track};audio.src=track.url;$('now-title').textContent=track.name;$('now-folder').textContent=track.artist?`${track.artist} · ${track.folder}`:track.folder;
  if('mediaSession' in navigator)navigator.mediaSession.metadata=new MediaMetadata({title:track.name,artist:track.artist||'Wave',album:track.folder});
  updateArtwork();if(lib()){refreshPlayingRows();markPlayingInBrowser();}syncPlayer();window.dispatchEvent(new Event('wave-track'));
  try{await audio.play();if(which==='server')window.wave.played(track.id).then(result=>{if(result?.count)track.playCount=result.count;}).catch(()=>{});}catch{if(which!=='soundcloud')notice('No se pudo reproducir esta canción. Comprueba su formato, su ubicación o la conexión al servidor.');}
}
function togglePlayback(){if(playing){if(audio.paused)audio.play().catch(error=>notice(error));else audio.pause();}else{const track=visibleTracks()[0];if(track)playTrack(track);}}
function step(delta, ended=false) {
  const rows=playbackQueue.length?playbackQueue:visibleTracks();if(!rows.length)return;
  const index=rows.findIndex(track=>track.id===playing?.id);
  if(ended&&repeat&&rows.length===1){audio.currentTime=0;audio.play().catch(error=>notice(error));return;}
  if(ended&&!repeat&&!shuffle&&index===rows.length-1){syncPlayer();return;}
  let next=(index+delta+rows.length)%rows.length;
  if(shuffle&&rows.length>1){next=(index+1+Math.floor(Math.random()*(rows.length-1)))%rows.length;}
  if(rows[next].id===playing?.id){audio.currentTime=0;audio.play().catch(error=>notice(error));return;}
  playTrack(rows[next],playbackQueue.length?playbackSource:source,true);
}
function syncPlayer() {
  const enabled=Boolean(playing||visibleTracks().length);for(const id of ['previous','play','next'])$(id).disabled=!enabled;
  $('open-song').disabled=!playing;$('play').replaceChildren(icon(audio.paused?'play':'pause'));$('play').setAttribute('aria-label',audio.paused?'Reproducir':'Pausar');
  if('mediaSession' in navigator)navigator.mediaSession.playbackState=playing?(audio.paused?'paused':'playing'):'none';
  window.dispatchEvent(new Event('wave-player'));
}
function renderTray() {
  $('tray-badge').textContent=String(tray.length);$('tray-list').replaceChildren();
  for(const entry of tray){const row=element('div',undefined,'tray-item');const details=element('div');details.append(element('strong',entry.name),element('small',entry.filename));row.append(icon('music'),details,iconAction('close',`Quitar ${entry.name} de la bandeja`,()=>window.wave.removeTray(entry.id).catch(error=>notice(error,'error','tray-notice'))));$('tray-list').append(row);}
  if(!tray.length)$('tray-list').append(element('p','Selecciona canciones de tu Mac y pulsa «Copiar a bandeja».'));
  $('paste-here').disabled=!tray.length||source!=='local'||!libraries.local.loaded||libraries.local.all||busy('paste');
  $('paste-elsewhere').disabled=!tray.length||busy('paste');$('clear-tray').disabled=!tray.length||busy('paste');
}
function toggleTray(show) { if(window.waveMotion)window.waveMotion.tray(show);else{$('tray').hidden=!show;document.body.classList.toggle('tray-open',show);}renderTray(); }
async function copySelection() {
  if(source!=='local'||!selected.size)return;
  try{tray=await window.wave.copy([...selected]);toggleTray(true);notice(`${countText(tray.length)} en la bandeja. Puedes pegarlas en la carpeta que quieras.`,'success','tray-notice');}
  catch(error){notice(error);}
}
async function pasteSongs(choose=false) {
  if(busy('paste'))return;opBegin('paste');if(lib())renderLibrary();else renderTray();notice('Copiando canciones…','loading','tray-notice');
  try {
    const result=await window.wave.paste({choose,folder:libraries.local.path});if(!result){notice('','','tray-notice');return;}
    if(result.library)adoptLocal(result.library);const overwritten=result.results.filter(item=>item.status==='overwritten').length;const copied=result.results.filter(item=>item.status==='copied').length;const same=result.results.filter(item=>item.status==='same').length;const errors=result.results.filter(item=>item.status==='error');
    const summary=[`${copied} copiadas`,`${overwritten} sobrescritas`,same?`${same} ya estaban en el destino`:null,errors.length?`${errors.length} errores: ${errors.map(item=>`${item.name}: ${item.error}`).join('; ')}`:null].filter(Boolean).join(' · ');
    notice(summary,errors.length?'error':'success','tray-notice');if(source==='local')notice(summary,errors.length?'error':'success');
  }catch(error){notice(error,'error','tray-notice');}finally{opEnd('paste');if(lib())renderLibrary();else renderTray();}
}
async function showSource(next) {
  beginNavigation();const changed=source!==next;if(changed){selected.clear();$('search').value='';notice('');}source=next;
  $('song-view').hidden=true;$('storage-area').hidden=next!=='local';if(next==='local')refreshVolumes();$('library').hidden=!lib();$('spotify').hidden=next!=='spotify';$('soundcloud').hidden=next!=='soundcloud';$('session').hidden=next!=='session';$('harmonic').hidden=next!=='harmonic';$('downloads').hidden=next!=='downloads';$('settings').hidden=next!=='settings';$('tree-area').hidden=!lib();
  for(const name of ['server','local','spotify','soundcloud','session','harmonic','downloads','settings'])$(`${name}-nav`).classList.toggle('active',next===name);
  window.dispatchEvent(new CustomEvent('wave-source',{detail:next}));
  if(lib())renderLibrary();else syncPlayer();renderTray();recordNavigation();
  if(window.__agentMode)return;
  if(next==='local'&&!libraries.local.loaded&&rememberedFolder)await localAction(window.wave.refresh);
  if(next==='server'&&!libraries.server.loaded)await loadServer();
  if(next==='spotify')window.wave.spotifyStatus().then(status=>{if(!status.configured)notice('Spotify no está configurado en el servidor.','error','spotify-notice');}).catch(error=>notice(error,'error','spotify-notice'));
}
async function refreshCurrent() {
  if(source==='local')await localAction(window.wave.refresh);
  if(source==='server'){await loadServer();}
}
function setView(next){beginNavigation();view=next;localStorage.setItem('wave_view',next);selected.clear();if(lib())renderLibrary();recordNavigation();}
async function searchSpotify(query,offset=0) {
  const request=++spotifyRequest;query=query.trim();if(query.length<2){notice('Escribe al menos dos caracteres.','error','spotify-notice');return;}
  $('spotify-search').disabled=true;$('spotify-prev').disabled=$('spotify-next').disabled=true;$('spotify-external').disabled=false;notice('Buscando en Spotify…','loading','spotify-notice');
  try {
    const result=await window.wave.spotifySearch(query,offset,$('spotify-market').value);if(request!==spotifyRequest)return;spotifyState=result;$('spotify-results').replaceChildren();
    for(const track of result.items){const row=element('div',undefined,'spotify-result');const image=element('img');image.alt='';if(/^https:\/\/i\.scdn\.co\//.test(track.cover))image.src=track.cover;const details=element('div',undefined,'result-details');details.append(element('strong',track.name),element('p',`${track.artist} · ${track.album}`));const open=action('Abrir en Spotify',()=>window.wave.openSpotify(track.externalURL).catch(error=>notice(error,'error','spotify-notice')));open.prepend(icon('external'));const playIt=action(undefined,()=>window.spotifyRemote?.playTracks(result.items,track),'spotify-play');playIt.append(icon('play'),element('span','Reproducir'));row.append(image,details,element('span',durationText(track.duration),'duration'),playIt,open);$('spotify-results').append(row);}
    $('spotify-count').textContent=`${result.total.toLocaleString('es-ES')} ${result.total===1?'resultado':'resultados'}`;$('spotify-page').textContent=`Página ${Math.floor(result.offset/10)+1}`;$('spotify-pagination').hidden=!result.items.length;$('spotify-prev').disabled=result.offset===0;$('spotify-next').disabled=!result.next||result.offset>=1000;notice(result.items.length?'':'No hay resultados para esta búsqueda.','success','spotify-notice');
  }catch(error){if(request===spotifyRequest)notice(error,'error','spotify-notice');}finally{if(request===spotifyRequest)$('spotify-search').disabled=false;}
}
for(const name of ['server','local','spotify','soundcloud','session','harmonic','downloads','settings'])$(`${name}-nav`).addEventListener('click',()=>window.wave.switchSource(name).catch(error=>notice(error)));
$('choose').addEventListener('click',()=>localAction(window.wave.chooseFolder));$('empty-choose').addEventListener('click',()=>localAction(window.wave.chooseFolder));$('refresh').addEventListener('click',refreshCurrent);
$('all-tracks').addEventListener('click',()=>navigate('',!lib().all));$('search').addEventListener('input',()=>{selected.clear();renderLibrary();if($('search').value.trim())loadForSearch();});$('sort').addEventListener('change',renderLibrary);
$('normal-view').addEventListener('click',()=>setView('normal'));$('advanced-view').addEventListener('click',()=>setView('advanced'));
$('select-all').addEventListener('change',()=>{for(const track of visibleTracks())$('select-all').checked?selected.add(track.id):selected.delete(track.id);renderTracks();});
$('clear-selection').addEventListener('click',()=>{selected.clear();renderTracks();});
$('session-selected').addEventListener('click',()=>{const ids=[...selected];openSessionPicker({which:source,ids,name:lib().tracks.find(t=>t.id===ids[0])?.name});});
$('session-this-folder').addEventListener('click',()=>openSessionPicker({which:source,folder:lib().path,name:lib().path.split('/').pop()}));$('copy-selected').addEventListener('click',copySelection);
$('hide-selected').addEventListener('click',()=>{const hidden=[...selected].every(id=>lib().state.hidden.includes(lib().tracks.find(track=>track.id===id)?.relPath));changeHidden([...selected],!hidden);});
$('tray-toggle').addEventListener('click',()=>toggleTray(!document.body.classList.contains('organizer-open')));$('tray-close').addEventListener('click',()=>toggleTray(false));$('paste-here').addEventListener('click',()=>pasteSongs());$('paste-elsewhere').addEventListener('click',()=>pasteSongs(true));$('clear-tray').addEventListener('click',()=>window.wave.removeTray(null).then(()=>notice('','','tray-notice')));
$('previous').addEventListener('click',()=>step(-1));$('next').addEventListener('click',()=>step(1));$('play').addEventListener('click',togglePlayback);
audio.addEventListener('play',()=>{syncPlayer();if(lib())refreshPlayingRows();});audio.addEventListener('pause',()=>{syncPlayer();if(lib())refreshPlayingRows();});audio.addEventListener('ended',()=>step(1,true));audio.addEventListener('error',()=>{if(playing?.source==='soundcloud')window.dispatchEvent(new Event('wave-unplayable'));else if(playing)notice('No se pudo abrir esta canción. Actualiza la biblioteca o comprueba la conexión.');});
$('server-form').addEventListener('submit',async event=>{event.preventDefault();notice('','','settings-notice');audio.pause();audio.removeAttribute('src');audio.load();playing=null;resetNow();libraries.server.loaded=false;serverGeneration++;try{$('server-url').value=await window.wave.saveServer($('server-url').value);showServerSecurity($('server-url').value);showEnroll((await window.wave.enrollStatus()).enrolled);}catch(error){notice(error,'error','settings-notice');}});
$('spotify-form').addEventListener('submit',event=>{event.preventDefault();searchSpotify($('spotify-query').value);});$('spotify-query').addEventListener('input',()=>{$('spotify-external').disabled=$('spotify-query').value.trim().length<2;});
$('spotify-prev').addEventListener('click',()=>searchSpotify(spotifyState.query,Math.max(0,spotifyState.offset-10)));$('spotify-next').addEventListener('click',()=>searchSpotify(spotifyState.query,spotifyState.offset+10));$('spotify-external').addEventListener('click',()=>window.wave.openSpotify(`https://open.spotify.com/search/${encodeURIComponent($('spotify-query').value.trim()||spotifyState.query)}`).catch(error=>notice(error,'error','spotify-notice')));
let sourceTransition=Promise.resolve();window.wave.onSource(next=>{sourceTransition=showSource(next);});window.wave.onTray(value=>{tray=value;renderTray();});window.wave.onRefresh(refreshCurrent);
// Cambios hechos por el agente: con `library` se aplica tal cual; si no, se refresca solo lo que tocó.
window.wave.onDataChanged(({channels=[],library:next}={})=>{
  if(next&&source==='local'&&libraries.local.root===next.folder){const l=libraries.local;localGeneration++;l.tracks=next.tracks;l.folders=next.folders;l.state=next.state;l.loadedFolders=new Set(next.loadedFolders||[]);renderLibrary();}
  if(!window.__agentMode&&(channels.includes('wave:like')||channels.includes('wave:played')))syncLikes();
  if(!next&&source==='server'&&channels.some(c=>/relocate|cloud|sync-now|set-server/.test(c)))loadServer();
});
function isEditingText() { return document.activeElement?.matches('textarea,select,[contenteditable="true"],input:not([type="checkbox"]):not([type="radio"])'); }
function copyCommand(){if(isEditingText())window.wave.clipboardCommand('copy');else copySelection();}
function pasteCommand(){if(isEditingText())window.wave.clipboardCommand('paste');else if(source==='local'&&tray.length&&!lib().all)pasteSongs();}
function selectCommand(){if(isEditingText())window.wave.clipboardCommand('selectAll');else if(lib()){for(const track of visibleTracks())selected.add(track.id);renderTracks();}}
window.wave.onCopy(copyCommand);window.wave.onPaste(pasteCommand);window.wave.onSelectAll(selectCommand);

if('mediaSession' in navigator){navigator.mediaSession.setActionHandler('play',()=>{if(playing)audio.play().catch(error=>notice(error));});navigator.mediaSession.setActionHandler('pause',()=>audio.pause());navigator.mediaSession.setActionHandler('previoustrack',()=>step(-1));navigator.mediaSession.setActionHandler('nexttrack',()=>step(1));}
function showEnroll(on){$('enroll-state').textContent=on?'Este Mac tiene acceso al servidor.':'Sin alta. Funciona mientras el servidor lo permita.';$('enroll-forget').hidden=!on;$('enroll-code').hidden=on;$('enroll-form').querySelector('.primary').hidden=on;}
$('enroll-form').addEventListener('submit',async event=>{event.preventDefault();notice('','','settings-notice');try{await window.wave.enroll($('enroll-code').value);$('enroll-code').value='';showEnroll(true);notice('Listo, este Mac ya tiene acceso.','success','settings-notice');}catch(error){notice(error,'error','settings-notice');}});
window.wave.relayCopyAvailable().then(on=>{$('relay-copy').disabled=!on;}).catch(()=>{});
$('relay-copy').addEventListener('click',async()=>{try{await window.wave.relayCopy();notice('Código copiado. Pégalo en Ajustes de Wave en el iPhone.','success','settings-notice');}catch(error){notice(error,'error','settings-notice');}});
$('enroll-forget').addEventListener('click',async()=>{try{await window.wave.enrollForget();showEnroll(false);}catch(error){notice(error,'error','settings-notice');}});
const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const mb=b=>b>=1e9?(b/1e9).toFixed(1)+' GB':Math.max(1,Math.round(b/1e6))+' MB';
let syncPlanId=null;
const songs=(n,one,many)=>n===1?`${one} 1 canción`:`${many} ${n} canciones`;
function hideSyncPreview(){syncPlanId=null;$('sync-preview').hidden=true;}
async function loadSyncFolders(){try{const {available,selected}=await window.wave.syncFolders();$('sync-folders').innerHTML=available.length?available.map(f=>`<label><input type="checkbox" value="${esc(f.name)}"${selected.includes(f.name)?' checked':''}> ${esc(f.name)}<small>${f.count} canciones</small></label>`).join(''):'<p>El servidor aún no tiene carpetas.</p>';}catch(error){$('sync-folders').innerHTML='';notice(error,'error','settings-notice');}}
$('sync-form').addEventListener('submit',async event=>{event.preventDefault();hideSyncPreview();try{const saved=await window.wave.syncFoldersSet([...$('sync-folders').querySelectorAll('input:checked')].map(i=>i.value));notice(saved.length?`Listo. Se sincronizan ${saved.length} carpetas.`:'Listo. No se sincroniza ninguna carpeta.','success','settings-notice');}catch(error){notice(error,'error','settings-notice');}});
$('sync-review').addEventListener('click',async()=>{hideSyncPreview();notice('','','settings-notice');try{const v=await window.wave.syncPreview();const total=v.local.count+v.remote.count;const paused=v.paused.length?` En pausa, sin revisar: ${v.paused.join(', ')}.`:'';if(!total){notice('No hay nada que borrar.'+paused,'success','settings-notice');return;}syncPlanId=v.planId;$('sync-summary').textContent=[v.local.count?`${songs(v.local.count,'Se quitará','Se quitarán')} de este Mac (${mb(v.local.bytes)}). Van a la papelera.`:'',v.remote.count?`${songs(v.remote.count,'Se quitará','Se quitarán')} del servidor (${mb(v.remote.bytes)}). Se guardan 30 días en su papelera.`:'',paused.trim()].filter(Boolean).join(' ');$('sync-items').innerHTML=[...v.local.items.map(i=>[i,'Mac']),...v.remote.items.map(i=>[i,'Servidor'])].map(([i,w])=>`<li>${esc(i.path)} <small>(${w})</small></li>`).join('');$('sync-preview').hidden=false;}catch(error){notice(error,'error','settings-notice');}});
$('sync-cancel').addEventListener('click',hideSyncPreview);
$('sync-confirm').addEventListener('click',async()=>{const id=syncPlanId;hideSyncPreview();try{const done=await window.wave.syncConfirm(id);notice(`Hecho. ${songs(done.local.length+done.remote.length,'Se quitó','Se quitaron')}${done.failed.length?` y ${done.failed.length} no se pudieron quitar`:''}.`,done.failed.length?'error':'success','settings-notice');}catch(error){notice(error,'error','settings-notice');}});
let syncInfo=null;
function ago(ms){const s=Math.max(0,Math.round((Date.now()-ms)/1000));if(s<45)return 'hace un momento';const m=Math.round(s/60);if(m<60)return `hace ${m} min`;const h=Math.round(m/60);if(h<24)return `hace ${h} h`;return new Date(ms).toLocaleDateString('es',{day:'numeric',month:'short'});}
function renderSyncStatus(){const v=syncInfo;if(!v)return;for(const id of ['sync-badge','sync-state'])$(id).dataset.state=v.state;$('sync-badge').hidden=v.state==='idle';$('sync-badge').querySelector('span').textContent=v.message;$('sync-badge').title=v.lastSync?`${v.message} · Última vez: ${ago(v.lastSync)}`:v.message;$('sync-message').textContent=v.message;$('sync-last').textContent=v.lastSync?`Última vez: ${ago(v.lastSync)}`:'';$('sync-now').disabled=v.state==='syncing';}
window.wave.onSyncStatus(v=>{syncInfo=v;renderSyncStatus();});
window.wave.syncStatus().then(v=>{syncInfo=v;renderSyncStatus();}).catch(()=>{});
$('sync-now').addEventListener('click',async()=>{try{syncInfo=await window.wave.syncNow();renderSyncStatus();}catch(error){notice(error,'error','settings-notice');}});
if(!window.__agentMode)setInterval(renderSyncStatus,30000);
document.addEventListener('DOMContentLoaded',()=>{window.wave.state().then(state=>{rememberedFolder=state.defaultFolder;folderPrefs={defaultFolder:state.defaultFolder,recentFolders:state.recentFolders};tray=state.tray;$('server-url').value=state.server;showServerSecurity(state.server);if(!window.__agentMode){window.wave.enrollStatus().then(r=>showEnroll(r.enrolled));loadSyncFolders();}if(state.local.folder)adoptLocal(state.local);renderTray();sourceTransition=showSource(state.source);}).catch(error=>notice(error));},{once:true});

// Astral: errors, suggestions box and finished improvements.
const reported = new Map();
function reportError(error) {
  try {
    const name = error?.name || 'Error', stack = String(error?.stack || ''), message = String(error?.message ?? error);
    const frame = stack.split('\n').find(line => /^\s+at /.test(line)) || message;
    const key = `${name}|${frame.replace(/\d+/g, '#')}`, now = Date.now();
    if (now - (reported.get(key) ?? -Infinity) < 60000) return;
    reported.set(key, now); if (reported.size > 50) reported.delete(reported.keys().next().value);
    window.wave.reportError({name, message, stack}).catch(() => {});
  } catch {}
}
window.addEventListener('error', event => reportError(event.error || event.message));
window.addEventListener('unhandledrejection', event => reportError(event.reason));
async function refreshAstral() { try { const state = await window.wave.astralStatus(); $('astral-enabled').checked = state.enabled; $('astral-token-state').textContent = state.hasToken ? 'Token guardado en este Mac.' : 'Sin token.'; $('astral-token-clear').hidden = !state.hasToken; } catch {} }
$('astral-form').addEventListener('submit', async event => {
  event.preventDefault(); notice('', '', 'settings-notice');
  try { await window.wave.astralConfig({enabled: $('astral-enabled').checked, token: $('astral-token').value}); $('astral-token').value = ''; await refreshAstral(); notice('Guardado.', 'success', 'settings-notice'); }
  catch (error) { notice(error, 'error', 'settings-notice'); }
});
$('astral-token-clear').addEventListener('click', async () => {
  notice('', '', 'settings-notice');
  try { await window.wave.astralConfig({enabled: $('astral-enabled').checked, clearToken: true}); await refreshAstral(); notice('Token quitado.', 'success', 'settings-notice'); }
  catch (error) { notice(error, 'error', 'settings-notice'); }
});
let suggestSection = 'server';
window.wave.onSuggest(section => { suggestSection = section; notice('', '', 'suggest-notice'); $('suggest-dialog').showModal(); $('suggest-text').focus(); });
$('suggest-cancel').addEventListener('click', () => $('suggest-dialog').close());
$('suggest-form').addEventListener('submit', async event => {
  event.preventDefault();
  try { await window.wave.suggest($('suggest-text').value, suggestSection); $('suggest-text').value = ''; $('suggest-dialog').close(); notice('Sugerencia enviada o guardada para enviarla.', 'success'); }
  catch (error) { notice(error, 'error', 'suggest-notice'); }
});
document.addEventListener('DOMContentLoaded', async () => {
  refreshAstral();
  try { const {count} = await window.wave.astralUpdates(); if (count) { notice(`Hay ${count} ${count === 1 ? 'mejora nueva' : 'mejoras nuevas'}.`, 'success'); await window.wave.astralAck(); } } catch {}
}, {once: true});

const artworkCache=new Map();
async function trackArtwork(track,which=source){
 const key=which+':'+track.id;if(!artworkCache.has(key))artworkCache.set(key,window.wave.artwork(which,track.id).catch(()=>''));return artworkCache.get(key);
}
function coverNode(track,which=source){
 const box=element('span',undefined,'track-cover');box.append(icon('music'));
 const load=()=>trackArtwork(track,which).then(url=>{if(!url||! /^(data:image\/(jpeg|png|webp);base64,|https:\/\/)/.test(url))return;const image=element('img');image.alt='';image.src=url;image.addEventListener('load',()=>box.replaceChildren(image));});const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();load();}});observer.observe(box);return box;
}
function updateArtwork(){const track=playing?.track;if(!track)return;const which=playing.source;const old=$('open-song').querySelector('svg,.track-cover');if(old)old.replaceWith(coverNode(track,which));document.querySelector('.song-art').replaceChildren(coverNode(track,which));}
async function refreshVolumes(){try{const volumes=await window.wave.volumes();$('storage-list').replaceChildren();for(const volume of volumes){const button=action(volume.name,()=>localAction(()=>window.wave.openVolume(volume.path)),'nav');button.prepend(icon('folder'));button.title=volume.path;$('storage-list').append(button);}if(!volumes.length)$('storage-list').append(element('p','No hay discos externos conectados.','view-note'));}catch(error){notice(error);}}
$('storage-refresh').addEventListener('click',refreshVolumes);
for(const command of ['minimize','maximize','close'])$('window-'+command).addEventListener('click',()=>window.wave.windowControl(command).catch(error=>notice(error)));
window.addEventListener('focus',()=>{if(source==='local')refreshVolumes();});

let likesRequest=null;
async function syncLikes(){if(likesRequest)return likesRequest;likesRequest=(async()=>{try{const next=await window.wave.likes();const changed=JSON.stringify(next)!==JSON.stringify(sharedLikes);sharedLikes=next;if(changed&&lib())renderTracks();updatePlayerHeart();}catch(error){if(source==='server')notice(error);}finally{likesRequest=null;}})();return likesRequest;}
async function setFavorite(track,which,desired){try{const key=which==='local'?track.cloudPath:track.relPath;const result=await window.wave.like(key,desired??!sharedLikes[key]);if(result.liked)sharedLikes[key]=true;else delete sharedLikes[key];if(lib())renderTracks();updatePlayerHeart();}catch(error){notice(error);throw error;}}
function cloudToast(message){toast(message,'success','cloud');}
$('cloud-toast-close').onclick=()=>$('cloud-toast').hidden=true;
$('favorites-filter').onclick=()=>{favoritesOnly=!favoritesOnly;$('favorites-filter').setAttribute('aria-pressed',String(favoritesOnly));renderLibrary();};
$('cloud-upload').onclick=async()=>{if(busy('cloud'))return;opBegin('cloud');renderLibrary();try{const result=await window.wave.cloudUpload();cloudToast(`${result.changed} canciones actualizadas en la nube. Puedes deshacer durante 30 minutos.`);}catch(error){notice(error);}finally{opEnd('cloud');renderLibrary();}};
$('cloud-download').onclick=async()=>{if(busy('cloud'))return;opBegin('cloud');renderLibrary();notice('Descargando y verificando música…','loading');try{const result=await window.wave.cloudDownload();adoptLocal(result.library);await showSource('local');await syncLikes();cloudToast(`${result.changed} canciones actualizadas en este Mac. Deshacer disponible durante 30 minutos.`);}catch(error){notice(error);}finally{opEnd('cloud');renderLibrary();}};
$('cloud-cancel').onclick=()=>{window.wave.cloudCancel().then(()=>notice('Transferencia cancelada.','loading')).catch(error=>notice(error));};
$('cloud-undo-local').onclick=async()=>{try{adoptLocal(await window.wave.cloudUndoLocal());cloudToast('Descarga deshecha.');}catch(error){notice(error);}};
$('cloud-history').onclick=async()=>{try{const values=await window.wave.cloudHistory();$('cloud-operations').replaceChildren();for(const value of values){const row=element('div');row.append(element('span',`${value.changed} cambios · hasta ${new Date(value.expires*1000).toLocaleTimeString()}`),action('Deshacer',async()=>{try{await window.wave.cloudUndo(value.id);await loadServer();$('cloud-history').click();cloudToast('Actualización del servidor deshecha. Actualiza tus dispositivos.');}catch(error){notice(error);}}));$('cloud-operations').append(row);}if(!values.length)$('cloud-operations').textContent='No hay actualizaciones recuperables.';}catch(error){notice(error);}};
let discoverTracks=[],discoverIndex=0,discoverSource='server';
function currentDiscover(){return discoverTracks[discoverIndex];}
async function renderDiscover(){const track=currentDiscover();$('discover-title').textContent=track?`${track.name} · ${track.folder}`:'Has recorrido esta playlist.';for(const id of ['discover-play','discover-skip','discover-like','discover-move'])$(id).disabled=!track;if(track){await playTrack(track,discoverSource);const cover=await trackArtwork(track,discoverSource);if(currentDiscover()?.id===track.id){$('discover-art').hidden=!cover;if(cover)$('discover-art').src=cover;}}}
$('discover-start').onclick=async()=>{try{await syncLikes();discoverSource=source;const folder=$('discover-category').value;if(!folder)throw new Error('Elige una carpeta con música.');
 if(source==='server'){const all=await window.wave.serverTracks('*');libraries.server.tracks=all;}
 const hidden=new Set(lib().state.hidden);discoverTracks=lib().tracks.filter(t=>(t.folderPath===folder||t.folderPath.startsWith(folder+'/'))&&!hidden.has(t.relPath)&&!sharedLikes[t.cloudPath||t.relPath]);for(let i=discoverTracks.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[discoverTracks[i],discoverTracks[j]]=[discoverTracks[j],discoverTracks[i]];}discoverIndex=0;$('discover-dialog').showModal();await renderDiscover();}catch(error){notice(error);}};
$('discover-play').onclick=togglePlayback;
$('discover-skip').onclick=()=>{discoverIndex++;renderDiscover().catch(error=>notice(error));};
$('discover-like').onclick=async()=>{const track=currentDiscover();if(!track)return;try{await setFavorite(track,discoverSource,true);discoverIndex++;await renderDiscover();}catch(error){cloudToast(error.message);}};
$('discover-close').onclick=()=>$('discover-dialog').close();
$('discover-move').onclick=async()=>{try{const values=await window.wave.serverFolders();$('relocate-folder').replaceChildren();for(const folder of values.folders.filter(f=>f.path)){const option=element('option',folder.name);option.value=folder.path;$('relocate-folder').append(option);} $('relocate-dialog').showModal();}catch(error){cloudToast(error.message);}};
$('relocate-close').onclick=()=>$('relocate-dialog').close();
$('relocate-confirm').onclick=async()=>{const track=currentDiscover();if(!track)return;$('relocate-confirm').disabled=true;try{const result=await window.wave.relocate(track.cloudPath||track.relPath,$('relocate-folder').value);$('relocate-dialog').close();cloudToast(`Canción enviada a ${$('relocate-folder').value}. Actualiza la copia local para descargar su nueva ubicación.`);discoverIndex++;await renderDiscover();libraries.server.loaded=false;}catch(error){cloudToast(error.message);}finally{$('relocate-confirm').disabled=false;}};
window.addEventListener('focus',syncLikes);
if(!window.__agentMode)setInterval(()=>{if(!document.hidden)syncLikes();},15000);

function updatePlayerHeart(){const track=playing?.track;$('player-like').disabled=!track||playing.source==='soundcloud';$('player-like').classList.toggle('liked',Boolean(track&&sharedLikes[track.cloudPath||track.relPath]));$('player-like').setAttribute('aria-pressed',String(Boolean(track&&sharedLikes[track.cloudPath||track.relPath])));}
$('player-like').onclick=()=>{if(playing)setFavorite(playing.track,playing.source).catch(()=>{});};window.addEventListener('wave-track',updatePlayerHeart);
$('discover-back-ten').onclick=()=>audio.currentTime=Math.max(0,audio.currentTime-10);
$('discover-forward-ten').onclick=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+10);};
$('discover-seek').oninput=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Number($('discover-seek').value)/1000*audio.duration;};
audio.addEventListener('timeupdate',()=>{if(Number.isFinite(audio.duration))$('discover-seek').value=audio.currentTime/audio.duration*1000;});
$('discover-dialog').addEventListener('keydown',event=>{if(event.target.matches('input,select'))return;if(event.key==='ArrowLeft'){$('discover-skip').click();event.preventDefault();}if(event.key==='ArrowRight'){$('discover-like').click();event.preventDefault();}});
const systemDark=matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){const mode=$('appearance').value;document.documentElement.dataset.theme=mode==='system'?(systemDark.matches?'dark':'light'):mode;document.documentElement.dataset.accent=$('accent').value;localStorage.setItem('wave_appearance',mode);localStorage.setItem('wave_accent',$('accent').value);}
$('appearance').value=localStorage.getItem('wave_appearance')||'system';$('accent').value=localStorage.getItem('wave_accent')||'system';$('appearance').onchange=$('accent').onchange=applyTheme;systemDark.addEventListener('change',applyTheme);applyTheme();

// Carpetas recientes y «Abrir al iniciar»: ninguna carpeta se abre sola salvo la marcada.
function renderRecent(){
  const box=$('recent-folders');const show=source==='local'&&!libraries.local.loaded&&folderPrefs.recentFolders.length>0;box.hidden=!show;if(!show)return;
  $('recent-list').replaceChildren(...folderPrefs.recentFolders.map(folder=>{
    const row=element('div',undefined,'recent-row');const open=action(undefined,()=>localAction(()=>window.wave.openRecent(folder)),'recent-open');
    open.append(icon('folder'),element('strong',folder.split('/').pop()||folder),element('small',folder.replace(/^\/Users\/[^/]+/,'~')));
    if(folderPrefs.defaultFolder===folder)open.append(element('span','Al iniciar','recent-badge'));
    const forget=iconAction('close','Quitar de recientes',async()=>{folderPrefs=await window.wave.forgetRecent(folder);renderRecent();});
    row.append(open,forget);return row;}));
}
async function refreshFolderPrefs(){try{folderPrefs=await window.wave.folderPrefs();rememberedFolder=folderPrefs.defaultFolder;if(lib())renderLibrary();}catch{}}
$('default-folder').addEventListener('change',async()=>{try{folderPrefs=await window.wave.setDefaultFolder($('default-folder').checked);rememberedFolder=folderPrefs.defaultFolder;notice($('default-folder').checked?'Esta carpeta se abrirá al iniciar Wave.':'Ninguna carpeta se abrirá sola al iniciar.','loading');}catch(error){notice(error);$('default-folder').checked=!$('default-folder').checked;}});
window.wave.onScanProgress?.(progress=>{if(progress.done)refreshFolderPrefs();});

// Cabecera contraíble y barra lateral contraíble, recordadas entre sesiones.
function applyLayout(){
  const compact=layoutOn('wave_compact_header'),collapsed=layoutOn('wave_sidebar_collapsed');
  const foldersCollapsed=layoutOn('wave_folders_collapsed');document.body.classList.toggle('folders-collapsed',foldersCollapsed);$('folders-toggle').setAttribute('aria-expanded',String(!foldersCollapsed));$('folders-toggle').title=foldersCollapsed?'Mostrar carpetas':'Ocultar carpetas';
  document.body.classList.toggle('compact-header',compact);document.body.classList.toggle('sidebar-collapsed',collapsed);
  $('toggle-header').setAttribute('aria-pressed',String(compact));$('toggle-header').lastChild.textContent=compact?'Expandir':'Contraer';$('toggle-header').querySelector('use').setAttribute('href',compact?'#i-down':'#i-up');
  $('toggle-sidebar').setAttribute('aria-pressed',String(collapsed));
}
// Cabecera y carpetas vienen contraídas por defecto; la barra lateral, desplegada.
const layoutDefaults={wave_compact_header:'1',wave_folders_collapsed:'1',wave_sidebar_collapsed:'0'};
function layoutOn(key){let v=null;try{v=localStorage.getItem(key);}catch{}return (v??layoutDefaults[key])==='1';}
function toggleLayout(key){try{localStorage.setItem(key,layoutOn(key)?'0':'1');}catch{}applyLayout();if(lib())renderLibrary();window.dispatchEvent(new Event('resize'));}
$('toggle-header').addEventListener('click',()=>toggleLayout('wave_compact_header'));
$('toggle-sidebar').addEventListener('click',()=>toggleLayout('wave_sidebar_collapsed'));
$('folders-toggle').addEventListener('click',()=>toggleLayout('wave_folders_collapsed'));
const reportRendererError=(message,stack)=>window.wave.relayError({message:String(message||'Error'),stack:String(stack||'')}).catch(()=>{});
window.addEventListener('error',event=>reportRendererError(event.message,event.error?.stack));
window.addEventListener('unhandledrejection',event=>reportRendererError(event.reason?.message||event.reason,event.reason?.stack));
// Mejoras que llegan de Astral: un aviso por mejora; al cerrarlo se da por vista.
window.wave.getUpdates().then(updates=>{
  for(const update of Array.isArray(updates)?updates.slice(0,3):[]){
    if(!update?.id)continue;
    const key=`astral-${update.id}`;
    toast(String(update.title||update.message||'Wave tiene una mejora nueva'),'success',key);
    toasts.get(key)?.querySelector('.icon-button')?.addEventListener('click',()=>window.wave.ackUpdate(update.id).catch(()=>{}));
  }
}).catch(()=>{});
document.addEventListener('keydown',event=>{if(event.metaKey&&event.ctrlKey&&event.key.toLowerCase()==='s'){event.preventDefault();toggleLayout('wave_sidebar_collapsed');}if(event.metaKey&&event.altKey&&(event.key.toLowerCase()==='h'||event.code==='KeyH')){event.preventDefault();toggleLayout('wave_compact_header');}});
applyLayout();
