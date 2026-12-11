// Música de prueba y servidor Wave falso (extraídos de test/smoke.cjs).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

function createMusic(folder) {
  const wav = Buffer.alloc(44+44100*2*12);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  for (let i=0;i<44100*12;i++) wav.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*220/44100)*(6000+4000*Math.sin(i/44100))),44+i*2);
  for (const album of ['Album A','Album B']) fs.mkdirSync(path.join(folder,album),{recursive:true});
  for (const file of ['Root.wav','Album A/Same.wav','Album A/Extra.wav']) fs.writeFileSync(path.join(folder,file),wav);
  fs.writeFileSync(path.join(folder,'Album B','Same.wav'),'old audio');
  fs.writeFileSync(path.join(folder,'notes.txt'),'not music');
  fs.writeFileSync(path.join(folder,'Album B','cover.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1sAAAAASUVORK5CYII=','base64'));
  return wav;
}

async function startFixture(wav) {
  const state = {hidden:[],orders:{}};
  const server = http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');const answer=value=>res.end(JSON.stringify(value));
    if(req.url==='/wave/api/likes')return answer({});
    if(req.url==='/wave/api/folders')return answer([{name:'Server Album',count:2}]);
    if(req.url==='/wave/api/desktop/state'){
      if(req.method==='POST'){let body='';for await(const part of req)body+=part;const operation=JSON.parse(body);if(operation.action==='hidden'){const hidden=new Set(state.hidden);operation.paths.forEach(p=>operation.hidden?hidden.add(p):hidden.delete(p));state.hidden=[...hidden];}else state.orders[operation.scope]=operation.paths;}
      return answer(state);
    }
    if(req.url==='/wave/api/folder/Server%20Album/tracks')return answer(['First','Second'].map(name=>({name,artist:'Wave Artist',filename:name+'.wav',relPath:'Server Album/'+name+'.wav',url:'/music/Server%20Album/'+name+'.wav',duration:12,play_count:2})));
    if(req.url==='/wave/api/play')return answer({count:3});
    if(req.url==='/wave/api/spotify/status')return answer({configured:true});
    if(req.url==='/wave/api/spotify/search-token')return answer({access_token:'temporary-smoke-token',expires_in:3600});
    if(req.url.startsWith('/wave/music/')){
      res.setHeader('Content-Type','audio/wav');res.setHeader('Accept-Ranges','bytes');let start=0,end=wav.length-1;
      if(req.headers.range){const match=/bytes=(\d+)-(\d*)/.exec(req.headers.range);if(match){start=Number(match[1]);if(match[2])end=Number(match[2]);res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${wav.length}`);}}
      res.setHeader('Content-Length',end-start+1);return res.end(req.method==='HEAD'?undefined:wav.subarray(start,end+1));
    }
    res.statusCode=404;answer({error:'Unknown fixture endpoint'});
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  return {url:`http://127.0.0.1:${server.address().port}/wave/`, close:()=>{server.closeAllConnections();server.close();}};
}

// Respuestas simuladas de servicios externos; null = no simulado.
function fakeExternal(url) {
  if (!url.startsWith('https://api.spotify.com/v1/search')) return null;
  return new Response(JSON.stringify({tracks:{items:[{id:'4BsmokeTrack',name:'Around the World',artists:[{name:'Daft Punk'}],album:{name:'Homework',images:[]},duration_ms:429000,external_urls:{spotify:'https://open.spotify.com/track/4BsmokeTrack'}}],total:1,next:null}}),{headers:{'Content-Type':'application/json'}});
}

module.exports = {createMusic, startFixture, fakeExternal};
