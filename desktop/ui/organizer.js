// Organizador: al arrastrar canciones o carpetas de la biblioteca local se abre un panel lateral
// con las carpetas como destino (mueve en disco) y categorías temporales para agrupar antes de mover.
(()=>{
const O={open:false,pinned:false,drag:null,expanded:new Set(['']),categories:[]};
const MIME='application/x-wave-items';
const storeKey=()=>`wave_categories:${libraries.local.root||''}`;
function loadCategories(){try{O.categories=JSON.parse(localStorage.getItem(storeKey())||'[]');}catch{O.categories=[];}}
function saveCategories(){try{localStorage.setItem(storeKey(),JSON.stringify(O.categories));}catch{}}
const err=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');

// ---------- qué se arrastra ----------
function itemsFromTarget(target){
  if(source!=='local'||!libraries.local.loaded)return null;
  const folder=target.closest?.('[data-folder]');
  if(folder&&folder.dataset.folder)return [{type:'folder',path:folder.dataset.folder,name:folder.dataset.folder.split('/').pop()}];
  const row=target.closest?.('tr.track,.column-track');if(!row?.dataset.id)return null;
  const ids=selected.has(row.dataset.id)?[...selected]:[row.dataset.id];
  return ids.map(id=>libraries.local.tracks.find(t=>t.id===id)).filter(Boolean).map(t=>({type:'track',id:t.id,name:t.name,relPath:t.relPath}));
}
document.addEventListener('dragstart',event=>{
  const items=itemsFromTarget(event.target);if(!items?.length)return;
  O.drag=items;try{event.dataTransfer.setData(MIME,JSON.stringify(items));}catch{}
  event.dataTransfer.effectAllowed='move';
  if(items.length>1){const ghost=element('div',`${items.length} canciones`,'org-ghost');document.body.append(ghost);event.dataTransfer.setDragImage(ghost,10,10);setTimeout(()=>ghost.remove(),0);}
  openPanel();
},true);
document.addEventListener('dragend',()=>{O.drag=null;if(!O.pinned)setTimeout(()=>{if(!O.drag)closePanel();},150);},true);

// ---------- panel ----------
function openPanel(manual=false){if(!manual&&(source!=='local'||!libraries.local.loaded))return;loadCategories();O.open=true;$('organizer').hidden=false;document.body.classList.add('organizer-open');render();}
function closePanel(){O.open=false;$('organizer').hidden=true;document.body.classList.remove('organizer-open','organizer-pinned');}
function dropZone(node,onDrop){
  node.addEventListener('dragover',event=>{if(O.drag||event.dataTransfer.types.includes(MIME)){event.preventDefault();event.dataTransfer.dropEffect='move';node.classList.add('org-over');}});
  node.addEventListener('dragleave',()=>node.classList.remove('org-over'));
  node.addEventListener('drop',event=>{event.preventDefault();node.classList.remove('org-over');let items=O.drag;try{items=JSON.parse(event.dataTransfer.getData(MIME))||items;}catch{}if(items?.length)onDrop(items);});
}
async function moveTo(items,folder,label){
  const name=folder?folder.split('/').pop():libraries.local.root.split('/').pop();
  notice(`Moviendo ${items.length===1?`«${items[0].name}»`:`${items.length} elementos`} a «${name}»…`,'loading','org');
  try{
    const result=await window.wave.move(items.map(({type,id,path})=>({type,id,path})),folder);
    const moved=result.results.filter(r=>r.status==='moved').length,same=result.results.filter(r=>r.status==='same').length,errors=result.results.filter(r=>r.status==='error');
    const keepPath=libraries.local.path;adoptLocal(result.library);if(libraries.local.folders.some(f=>f.path===keepPath))libraries.local.path=keepPath;selected.clear();renderLibrary();
    notice([`${moved} ${moved===1?'elemento movido':'elementos movidos'} a «${name}»`,same?`${same} ya estaban allí`:'',errors.length?`${errors.length} con error: ${errors[0].error}`:''].filter(Boolean).join(' · ')+'.',errors.length?'error':'success','org');
    if(label)render();return result;
  }catch(error){notice(err(error),'error','org');}
}
function folderTree(){
  const box=element('div',undefined,'org-tree');const folders=libraries.local.folders;
  const build=(parentPath,depth)=>{
    for(const folder of folders.filter(f=>f.parent===parentPath).sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true}))){
      const row=element('div',undefined,'org-folder');row.style.setProperty('--depth',depth);
      const loaded=libraries.local.loadedFolders.has(folder.path),hasKids=folders.some(f=>f.parent===folder.path);
      const toggle=iconAction('down',`Ver subcarpetas de ${folder.name}`,async()=>{if(!loaded){try{const st=await window.wave.localFolder(folder.path);libraries.local.folders=st.folders;libraries.local.tracks=st.tracks;libraries.local.loadedFolders=new Set(st.loadedFolders||[]);}catch(error){notice(err(error),'error','org');}}O.expanded.has(folder.path)?O.expanded.delete(folder.path):O.expanded.add(folder.path);render();});
      toggle.classList.add('org-toggle');toggle.classList.toggle('collapsed',!O.expanded.has(folder.path));toggle.style.visibility=loaded&&!hasKids?'hidden':'visible';
      const target=element('div',undefined,'org-target');target.append(icon('folder'),element('span',folder.name));target.title=`Soltar para mover a «${folder.name}»`;
      dropZone(target,items=>moveTo(items,folder.path));row.append(toggle,target);box.append(row);
      if(O.expanded.has(folder.path))build(folder.path,depth+1);
    }
  };
  const root=element('div',undefined,'org-folder');const rootTarget=element('div',undefined,'org-target org-root');rootTarget.append(icon('music'),element('span',libraries.local.root.split('/').pop()||'Biblioteca'));dropZone(rootTarget,items=>moveTo(items,''));root.append(rootTarget);box.append(root);
  build('',1);return box;
}
function categoryNode(cat){
  const wrap=element('div',undefined,'org-cat');
  const head=element('div',undefined,'org-target org-cat-head');head.append(icon('tray'),element('span',cat.name),element('b',String(cat.items.length)));
  dropZone(head,items=>{const keys=new Set(cat.items.map(i=>i.type+':'+(i.id||i.path)));for(const item of items)if(!keys.has(item.type+':'+(item.id||item.path)))cat.items.push(item);saveCategories();render();notice(`${items.length} ${items.length===1?'elemento añadido':'elementos añadidos'} a «${cat.name}».`,'success','org');});
  head.addEventListener('click',()=>{cat.open=!cat.open;saveCategories();render();});
  wrap.append(head);
  if(cat.open){
    const list=element('div',undefined,'org-cat-items');
    for(const item of cat.items){const row=element('div',undefined,'org-cat-item');row.append(icon(item.type==='folder'?'folder':'music'),element('span',item.name));row.append(iconAction('close','Quitar de la categoría',()=>{cat.items=cat.items.filter(i=>i!==item);saveCategories();render();}));list.append(row);}
    if(!cat.items.length)list.append(element('p','Arrastra aquí canciones o carpetas.','org-hint'));
    const actions=element('div',undefined,'org-cat-actions');
    const select=element('select');select.setAttribute('aria-label',`Mover «${cat.name}» a`);select.append(Object.assign(element('option','Mover todo a…'),{value:'__'}),Object.assign(element('option',libraries.local.root.split('/').pop()),{value:''}),...libraries.local.folders.filter(f=>f.path).sort((a,b)=>a.path.localeCompare(b.path,'es')).map(f=>Object.assign(element('option',f.path),{value:f.path})));
    select.addEventListener('change',async()=>{if(select.value==='__'||!cat.items.length)return;const ok=await moveTo(cat.items,select.value,true);if(ok){const failed=new Set(ok.results.filter(r=>r.status==='error').map(r=>r.type+':'+(r.id||r.path)));cat.items=cat.items.filter(i=>failed.has(i.type+':'+(i.id||i.path)));saveCategories();render();}});
    actions.append(select,action('Renombrar',()=>{const input=element('input');input.value=cat.name;input.className='org-rename';head.querySelector('span').replaceWith(input);input.focus();input.select();const done=()=>{const v=input.value.trim();if(v)cat.name=v;saveCategories();render();};input.addEventListener('keydown',e=>{if(e.key==='Enter')done();if(e.key==='Escape')render();});input.addEventListener('blur',done);},'h-quiet'),action('Eliminar',()=>{O.categories=O.categories.filter(c=>c!==cat);saveCategories();render();},'h-quiet'));
    list.append(actions);wrap.append(list);
  }
  return wrap;
}
// Bandeja de copias integrada en el panel: copiar desde la lista y pegar en la carpeta abierta o en otra.
function traySection(){
  const box=element('div',undefined,'org-tray');
  const head=element('div',undefined,'org-target org-tray-head');head.append(icon('copy'),element('span','Bandeja de copias'),element('b',String(tray.length)));head.title='Suelta canciones aquí para copiarlas a la bandeja';
  dropZone(head,async items=>{const ids=items.filter(i=>i.type==='track').map(i=>i.id);if(!ids.length){notice('La bandeja admite canciones, no carpetas.','error','org');return;}try{tray=await window.wave.copy(ids);render();notice(`${countText(tray.length)} en la bandeja.`,'success','org');}catch(error){notice(err(error),'error','org');}});
  box.append(head);
  if(tray.length){const list=element('div',undefined,'org-cat-items');for(const entry of tray){const row=element('div',undefined,'org-cat-item');row.append(icon('music'),element('span',entry.name),iconAction('close','Quitar de la bandeja',()=>window.wave.removeTray(entry.id).then(v=>{tray=v;render();}).catch(error=>notice(err(error),'error','org'))));list.append(row);}box.append(list);}
  else box.append(element('p','Selecciona canciones y pulsa «Copiar a bandeja» (⌘C) o suéltalas aquí.','org-hint'));
  const actions=element('div',undefined,'org-cat-actions');
  const here=action('Pegar en esta carpeta',()=>pasteSongs(false),'primary');here.disabled=!tray.length||source!=='local'||!libraries.local.loaded||libraries.local.all;
  const elsewhere=action('Elegir destino…',()=>pasteSongs(true));elsewhere.disabled=!tray.length;
  const clear=action('Vaciar',()=>window.wave.removeTray(null).then(v=>{tray=v;render();}),'h-quiet');clear.disabled=!tray.length;
  actions.append(here,elsewhere,clear);if(tray.length)box.append(element('p','Al pegar se sobrescriben los archivos con el mismo nombre.','org-hint'));box.append(actions);return box;
}
function render(){
  document.body.classList.toggle('organizer-pinned',O.open&&O.pinned);
  if(!O.open)return;const body=$('organizer-body');body.replaceChildren();
  body.append(traySection());
  if(source==='local'&&libraries.local.loaded)body.append(element('div','Mover a carpeta','org-label'),folderTree());
  else body.append(element('div','Mover a carpeta','org-label'),element('p','Abre una carpeta en «Música de este Mac» para mover canciones y carpetas.','org-hint'));
  body.append(element('div','Categorías temporales','org-label'));
  const cats=element('div',undefined,'org-cats');for(const cat of O.categories)cats.append(categoryNode(cat));
  const form=element('form',undefined,'org-new');const input=element('input');input.placeholder='Nueva categoría';input.setAttribute('aria-label','Nombre de la nueva categoría');input.maxLength=60;
  form.append(input,Object.assign(element('button','Crear'),{type:'submit'}));form.addEventListener('submit',e=>{e.preventDefault();const name=input.value.trim();if(!name)return;O.categories.push({id:Date.now().toString(36),name,items:[],open:true});saveCategories();render();});
  cats.append(form);body.append(cats);
  $('organizer-pin').setAttribute('aria-pressed',String(O.pinned));$('organizer-pin').title=O.pinned?'Cerrar al soltar':'Mantener abierto';
}
$('organizer-close').addEventListener('click',()=>{O.pinned=false;closePanel();});
$('organizer-pin').addEventListener('click',()=>{O.pinned=!O.pinned;render();});
// La entrada «Bandeja de copias» de la barra lateral abre este panel (sin necesidad de arrastrar).
window.toggleTray=show=>{if(show){O.pinned=true;openPanel(true);}else{O.pinned=false;closePanel();}};
window.wave.onTray(()=>render());
window.addEventListener('wave-source',()=>{if(O.open)render();});
window.waveOrganizer={open:()=>{O.pinned=true;openPanel(true);},close:closePanel,state:O};
})();
