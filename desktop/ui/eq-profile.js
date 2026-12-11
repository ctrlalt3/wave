// Perfil de sonido: 4 bandas con ganancia limitada. El JSON es el mismo en desktop e iOS.
(()=>{
const BANDS=Object.freeze([
  {id:'bass',type:'lowshelf',frequency:90},
  {id:'lowMid',type:'peaking',frequency:400,q:1},
  {id:'presence',type:'peaking',frequency:3000,q:1},
  {id:'treble',type:'highshelf',frequency:10000},
].map(Object.freeze));
const LIMIT=6;
const clamp=value=>Number.isFinite(value)?Math.max(-LIMIT,Math.min(LIMIT,value)):0;
function createProfile(gains={},enabled=false){
  return {version:1,enabled:enabled===true,gains:Object.fromEntries(BANDS.map(band=>[band.id,clamp(gains?.[band.id])]))};
}
// Preamp en dB: baja tanto como la mayor subida, para no recortar.
function preampDb(gains){return 0-Math.max(0,...BANDS.map(band=>clamp(gains?.[band.id])));}
// null si no hay perfil guardado o no se entiende.
function parseProfile(text){
  try{const value=JSON.parse(text);return value?.version===1&&value.gains?createProfile(value.gains,value.enabled):null;}catch{return null;}
}
const api={BANDS,LIMIT,createProfile,preampDb,parseProfile};
if(typeof module!=='undefined')module.exports=api;else window.waveEqProfile=api;
})();
