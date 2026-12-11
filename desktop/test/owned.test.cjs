const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');
const {ownedMatcher}=require('../beatport-client.cjs');
test('«En este Mac»: reconoce artista y título con tildes y no marca títulos sin letras latinas',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'wave-owned-'));
  try{
    await fs.writeFile(path.join(dir,'Beyoncé - Halo.mp3'),'');
    const has=await ownedMatcher([dir]);
    assert.equal(has({title:'Halo',mix:'',artists:['Beyonce']}),true);
    assert.equal(has({title:'Halo',mix:'',artists:['Otro Grupo']}),false);
    assert.equal(has({title:'夜に駆ける',mix:'',artists:[]}),false);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
