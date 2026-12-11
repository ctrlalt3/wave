// Ajustes > Sonido y el asistente A/B. La lógica está en eq-wizard.js.
(()=>{
const {createWizard,pickFragments,fragmentStart,FRAGMENT_SECONDS}=window.waveEqWizard;
const dialog=$('eq-wizard'),HELP=$('eq-help').textContent;
let session=null,confirmingDelete=false;
function renderSound(){
  const profile=window.waveEq.get();confirmingDelete=false;
  $('eq-help').hidden=Boolean(profile);$('eq-help').textContent=HELP;
  $('eq-toggle').hidden=$('eq-delete').hidden=!profile;$('eq-enabled').checked=Boolean(profile?.enabled);
  $('eq-start').textContent=profile?'Repetir ajuste':'Ajustar mi sonido';$('eq-start').classList.toggle('primary',!profile);
  $('eq-delete').textContent='Borrar ajuste';
}
$('eq-enabled').addEventListener('change',()=>{window.waveEq.set({...window.waveEq.get(),enabled:$('eq-enabled').checked});$('eq-result').textContent='';});
$('eq-delete').addEventListener('click',()=>{
  if(!confirmingDelete){confirmingDelete=true;$('eq-delete').textContent='Confirmar borrado';return;}
  window.waveEq.set(null);renderSound();$('eq-result').textContent='Ajuste borrado.';$('eq-start').focus();
});
$('eq-delete').addEventListener('blur',()=>{confirmingDelete=false;$('eq-delete').textContent='Borrar ajuste';});

async function candidates(){
  const visible=(tracks,state)=>{const hidden=new Set(state?.hidden||[]);return tracks.filter(track=>!hidden.has(track.relPath));};
  const loaded=library=>visible(library.tracks,library.state);
  let local=loaded(libraries.local),server=loaded(libraries.server);
  if(libraries.local.root||rememberedFolder){
    try{
      if(!libraries.local.root)await window.wave.refresh();
      const result=await window.wave.localAll();local=visible(result.tracks,result.state);
    }catch{}
  }
  if(libraries.server.loaded||!local.length){
    try{if(!libraries.server.loaded)await window.wave.serverFolders();server=visible(await window.wave.serverTracks('*'),libraries.server.state);}catch{}
  }
  // Local primero: si la canción está en los dos sitios, se escucha el archivo del Mac.
  return [...local,...server];
}
function setBusy(busy){for(const id of ['eq-a','eq-b','eq-pick-a','eq-pick-b','eq-same'])$(id).disabled=busy;}
function listen(side){
  const option=session.wizard.current()[side];window.waveEq.preview(option.gains,option.trimDb);
  for(const id of ['a','b'])$(`eq-${id}`).setAttribute('aria-pressed',String(id===side));
  if(audio.paused)audio.play().catch(()=>{});
}
function load(track){
  session.track=track;session.start=null;
  audio.src=track.url;audio.loop=true;
  $('eq-track').textContent=`Sonando: ${track.name}`;
  audio.play().catch(()=>{});
}
function showStep(){
  const step=session.wizard.current(),fragments=session.fragments;
  // Una canción por banda: la segunda vuelta repite la misma.
  const track=fragments[window.waveEqProfile.BANDS.findIndex(band=>band.id===step.band)%fragments.length];
  $('eq-step').textContent=step.round?`Para afinar: ${step.number} de ${step.total}`:`Comparación ${step.number} de ${step.total}`;
  if(session.track!==track)load(track);
  setBusy(false);listen('a');
}
async function start(){
  if(session)return;
  const current=session={previous:{src:audio.getAttribute('src'),time:audio.currentTime,paused:audio.paused},wizard:createWizard(),fragments:[],track:null,start:null};
  audio.pause();$('eq-result').textContent='';$('eq-step').textContent='';$('eq-track').textContent='Buscando canciones…';setBusy(true);
  dialog.showModal();
  const tracks=await candidates();
  if(session!==current)return;
  current.fragments=pickFragments(tracks,sharedLikes);
  if(!current.fragments.length){$('eq-track').textContent='No hay canciones para probar. Elige una carpeta de música o conecta el servidor.';return;}
  showStep();$('eq-a').focus();
}
function answer(choice){
  if(session.wizard.answer(choice)){showStep();return;}
  const gains=session.wizard.gains(),changed=Object.values(gains).some(Boolean);
  window.waveEq.set({gains,enabled:true});
  dialog.close();
  $('eq-result').textContent=changed?'Listo. Tu ajuste ya está activado.':'No notaste diferencias, así que tu música suena igual que antes.';
}
// Terminar, cancelar o Esc: se restaura lo guardado y lo que estaba sonando.
dialog.addEventListener('close',()=>{
  if(!session)return;const {previous,track}=session;session=null;
  window.waveEq.preview(null);renderSound();
  // Cerrado antes de cargar una canción de prueba: solo hay que deshacer la pausa.
  if(!track){if(!previous.paused)audio.play().catch(()=>{});return;}
  audio.pause();audio.loop=false;
  if(!previous.src){audio.removeAttribute('src');audio.load();return;}
  audio.src=previous.src;
  audio.addEventListener('loadedmetadata',()=>{audio.currentTime=previous.time;},{once:true});
  if(!previous.paused)audio.play().catch(()=>{});
});
audio.addEventListener('loadedmetadata',()=>{if(session?.track){session.start=fragmentStart(audio.duration);audio.currentTime=session.start;}});
audio.addEventListener('timeupdate',()=>{
  if(session?.start==null)return;
  if(audio.currentTime<session.start-0.5||audio.currentTime>session.start+FRAGMENT_SECONDS)audio.currentTime=session.start;
});
// Si una canción no se puede abrir, se prueba con las demás.
audio.addEventListener('error',()=>{
  if(!session?.track)return;
  session.fragments=session.fragments.filter(track=>track!==session.track);session.track=null;session.start=null;
  if(session.fragments.length){showStep();return;}
  setBusy(true);audio.removeAttribute('src');$('eq-track').textContent='No se pudo reproducir ninguna canción de prueba. Comprueba tus archivos o la conexión.';
  session.track={};
});
$('eq-start').addEventListener('click',start);
$('eq-cancel').addEventListener('click',()=>dialog.close());
for(const side of ['a','b']){$(`eq-${side}`).addEventListener('click',()=>listen(side));$(`eq-pick-${side}`).addEventListener('click',()=>answer(side));}
$('eq-same').addEventListener('click',()=>answer('same'));
renderSound();
})();
