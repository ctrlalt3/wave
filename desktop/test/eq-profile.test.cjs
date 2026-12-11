const test=require('node:test');
const assert=require('node:assert/strict');
const {BANDS,createProfile,preampDb,parseProfile}=require('../ui/eq-profile.js');

test('4 bandas con las frecuencias del diseño',()=>{
  assert.deepEqual(BANDS.map(b=>b.frequency),[90,400,3000,10000]);
});
test('limita a ±6 dB y descarta valores no numéricos',()=>{
  assert.deepEqual(createProfile({bass:20,lowMid:-9,presence:'3',treble:NaN}).gains,{bass:6,lowMid:-6,presence:0,treble:0});
});
test('el preamp compensa la mayor subida',()=>{
  assert.equal(preampDb({bass:6,presence:2}),-6);
  assert.equal(preampDb({bass:-4}),0);
});
test('JSON de ida y vuelta; lo ilegible se ignora',()=>{
  const profile=createProfile({bass:3,treble:-2},true);
  assert.deepEqual(parseProfile(JSON.stringify(profile)),profile);
  for(const bad of [null,'','{','{}','{"version":2,"gains":{}}'])assert.equal(parseProfile(bad),null);
});
