const test=require('node:test');
const assert=require('node:assert/strict');
const {BANDS}=require('../ui/eq-profile.js');
const {loudnessDb,createWizard,pickFragments,fragmentStart}=require('../ui/eq-wizard.js');

// Elige siempre la opción con más ganancia en la banda que se compara.
const louder=step=>step.a.gains[step.band]>step.b.gains[step.band]?'a':'b';
function run(wizard,choose){
  const steps=[];
  while(wizard.current()){const step=wizard.current();steps.push(step);wizard.answer(choose(step));}
  return steps;
}

test('dos rondas por banda, máximo 8 comparaciones y ±6 dB',()=>{
  const wizard=createWizard();
  const steps=run(wizard,louder);
  assert.deepEqual(steps.map(s=>[s.band,s.round]),[0,1].flatMap(r=>BANDS.map(b=>[b.id,r])));
  assert.deepEqual(wizard.gains(),{bass:6,lowMid:6,presence:6,treble:6});
  assert.equal(wizard.answer('a'),null);
});
test('"no noto diferencia" deja la banda igual y no la repite',()=>{
  const wizard=createWizard();
  const steps=run(wizard,step=>step.band==='bass'?(step.a.gains.bass<step.b.gains.bass?'a':'b'):'same');
  assert.equal(steps.length,5);
  assert.deepEqual([steps[4].band,steps[4].round,steps[4].number,steps[4].total],['bass',1,1,1]);
  assert.deepEqual(wizard.gains(),{bass:-6,lowMid:0,presence:0,treble:0});
  const flat=createWizard();
  assert.equal(run(flat,()=>'same').length,4);
});
test('A y B suenan al mismo volumen sin subir ninguna',()=>{
  for(const step of run(createWizard(),louder)){
    const level=option=>loudnessDb(option.gains)+option.trimDb;
    assert.ok(Math.abs(level(step.a)-level(step.b))<1e-9);
    assert.ok(step.a.trimDb<=0&&step.b.trimDb<=0);
  }
});
test('qué opción es A depende del azar',()=>{
  const first=random=>createWizard(()=>random).current().a.gains.bass;
  assert.equal(first(0.9),4);assert.equal(first(0.1),-4);
});
test('fragmentos: favoritas, luego más escuchadas, sin repetidas',()=>{
  const track=(relPath,playCount=0)=>({relPath,playCount,url:'u:'+relPath});
  const tracks=[track('c'),track('b',9),track('a'),track('d',2),track('b',9),{relPath:'sin-url'}];
  assert.deepEqual(pickFragments(tracks,{a:true},3).map(t=>t.relPath),['a','b','d']);
  assert.equal(pickFragments(tracks).length,4);
  assert.deepEqual(pickFragments([]),[]);
});
test('el fragmento cabe en la canción',()=>{
  assert.equal(fragmentStart(200),80);
  assert.equal(fragmentStart(25),5);
  assert.equal(fragmentStart(12),0);
  assert.equal(fragmentStart(NaN),0);
});
