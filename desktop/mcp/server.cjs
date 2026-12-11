#!/usr/bin/env node
// Servidor MCP (stdio) para depurar Wave en un entorno aislado. stdout es del protocolo: no escribir en él.
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const {McpServer} = require('@modelcontextprotocol/sdk/server/mcp.js');
const {StdioServerTransport} = require('@modelcontextprotocol/sdk/server/stdio.js');
const {z} = require('zod');
const {createMusic, startFixture} = require('./fixture.cjs');
const logs = require('./logs.cjs');
const interact = require('./interact.cjs');
const backend = require('./backend.cjs');
const data = require('./data.cjs');
const ios = require('./ios.cjs');

let current = null; // {temp, child, fixture, pending, launched, cancelled, stopping}
let nextId = 0;

const session = {
  active: () => Boolean(current?.ready),
  log: (source, level, message) => logs.add(source,level,message),
  call(cmd, args = {}, timeout = 15000) {
    if (!session.active()) return Promise.reject(new Error('Wave no está arrancada: usa wave_start.'));
    const {child, pending} = current, id = ++nextId;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Wave no respondió a "${cmd}" en ${timeout} ms.`)); },timeout);
      pending.set(id,{resolve:value => { clearTimeout(timer); resolve(value); }, reject:error => { clearTimeout(timer); reject(error); }});
      child.send({id,cmd,args},error => { if (error) pending.get(id)?.reject(error); });
    });
  },
};

async function start(kind, options) {
  if (current) throw new Error('Wave ya está arrancada: usa wave_stop para reiniciar.');
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'wave-mcp-'));
  const run = current = {temp, pending:new Map(), ready:false};
  const launching = launch(run,kind,options);
  run.launched = launching.catch(() => {});
  try { return await launching; }
  catch (error) {
    const cancelled = run.cancelled;
    await stop();
    throw cancelled ? new Error('Arranque cancelado por wave_stop.') : error;
  }
}

async function launch(run, kind, {musicDir, engineDir} = {}) {
  const {temp} = run;
  // Tras cada espera: si llegó wave_stop, no se lanza nada más.
  const check = () => { if (run.cancelled) throw new Error('Arranque cancelado por wave_stop.'); };
  const dir = name => { const full = path.join(temp,name); fs.mkdirSync(full,{recursive:true}); return full; };
  const music = dir('Music'), home = dir('home');
  // Con música propia, la de prueba solo alimenta al servidor falso.
  const wav = createMusic(musicDir ? dir('sample') : music);
  if (musicDir) await data.copyMusic(musicDir,music);
  // El motor se usa donde está, sin copiar.
  const harmonicDir = engineDir ? await data.folder(engineDir,'engineDir') : dir('harmonic');
  const real = data.realServices(), credentials = real && process.env.WAVE_MCP_BEATPORT_DIR;
  const beatportDir = credentials ? await data.folder(credentials,'WAVE_MCP_BEATPORT_DIR') : dir('beatport');
  check();
  const own = await backend.start({kind,temp,music,log:session.log});
  const url = own ? own.url : (run.fixture = await startFixture(wav)).url;
  // Las rutas de DJ Harmonic apuntan por defecto a la carpeta personal: se fijan dentro del temporal.
  fs.writeFileSync(path.join(dir('settings'),'settings.json'),JSON.stringify({server:url,harmonicDir,downloadDir:dir('downloads'),beatportDir}));
  // HOME temporal y proxy muerto para que los subprocesos (yt-dlp, scdl) no lean datos reales ni salgan a internet.
  const env = {...process.env, HOME:home, WAVE_MCP_TEMP:temp, HTTP_PROXY:'http://127.0.0.1:9', HTTPS_PROXY:'http://127.0.0.1:9', NO_PROXY:'127.0.0.1,localhost', http_proxy:'http://127.0.0.1:9', https_proxy:'http://127.0.0.1:9', no_proxy:'127.0.0.1,localhost'};
  delete env.ELECTRON_RUN_AS_NODE;
  // Sin cuentas reales, los errores de prueba no deben llegar al Astral real.
  if (!real) for (const key of ['ASTRAL_TOKEN','RELAY_TOKEN','RELAY_READ_TOKEN','WAVE_RELAY_URL','RELAY_PUBLISH_TOKEN']) delete env[key];
  check();
  const child = run.child = spawn(require('electron'),[path.join(__dirname,'harness.cjs')],{env, stdio:['ignore','pipe','pipe','ipc']});
  for (const [stream,level] of [[child.stdout,'info'],[child.stderr,'error']]) readline.createInterface({input:stream}).on('line',line => session.log('main',level,line));
  await new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error('Wave no arrancó en 30 s.')),30000);
    const fail = message => { clearTimeout(timer); reject(new Error(message)); };
    child.on('error',error => fail(error.message));
    child.on('exit',code => {
      fail(`Wave se cerró al arrancar (código ${code}).`);
      for (const request of run.pending.values()) request.reject(new Error('Wave se cerró.'));
      if (run.ready && current === run) { session.log('main','error',`Wave se cerró (código ${code}).`); stop(); }
    });
    child.on('message',message => {
      if (message.type === 'log') return session.log(message.source,message.level,message.message);
      if (message.type === 'ready') { clearTimeout(timer); run.ready = true; return resolve(); }
      const request = run.pending.get(message.id); if (!request) return;
      run.pending.delete(message.id);
      if ('error' in message) request.reject(new Error(message.error)); else request.resolve(message.result);
    });
  });
  await backend.connected({kind,session});
  check();
  return {url, music, real, beatport:Boolean(credentials)};
}

async function kill(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit',resolve));
  const force = setTimeout(() => child.kill('SIGKILL'),3000);
  child.kill(); await exited; clearTimeout(force);
}

// current no se libera hasta terminar: así un wave_start nuevo no se cruza con el que se está cerrando.
async function stop() {
  const run = current; if (!run) return false;
  run.stopping ??= (async() => {
    run.cancelled = true; run.ready = false;
    // Matar los procesos desbloquea las esperas de un arranque en curso.
    await Promise.all([kill(run.child),backend.stop()]);
    await run.launched;
    run.fixture?.close();
    fs.rmSync(run.temp,{recursive:true,force:true,maxRetries:3});
    current = null;
  })();
  await run.stopping;
  return true;
}

const mcp = new McpServer({name:'wave-debug',version:'1.0.0'});
const text = value => ({content:[{type:'text',text:value}]});

mcp.registerTool('wave_start',{
  description:'Arranca Wave aislada (datos temporales, música de prueba, sin red externa salvo en modo de servicios reales).',
  inputSchema:{
    backend:z.enum(['fixture','flask']).default('fixture').describe('Servidor falso o backend Flask real'),
    musicDir:z.string().optional().describe('Carpeta de música del usuario; se trabaja sobre una copia temporal (máx. 2 GB)'),
    engineDir:z.string().optional().describe('Carpeta del motor de análisis armónico (no se copia)'),
  },
},async({backend:kind,musicDir,engineDir}) => {
  const {url,music,real,beatport} = await start(kind,{musicDir,engineDir});
  const warning = real ? `AVISO: modo de servicios reales; esta sesión actúa sobre cuentas reales. Confirma con el usuario antes de escribir en una cuenta (playlists, reproducción). Beatport: ${beatport ? 'credenciales de WAVE_MCP_BEATPORT_DIR (pueden renovarse en esa carpeta)' : 'sin credenciales (falta WAVE_MCP_BEATPORT_DIR)'}. Spotify: el usuario debe iniciar sesión en esta sesión.\n` : '';
  return text(`${warning}Wave arrancada (${kind}). Servidor: ${url} Música local: ${music}${musicDir ? ' (copia de musicDir)' : ''}`);
});

mcp.registerTool('wave_stop',{description:'Cierra Wave y borra sus temporales.'},
  async() => text(await stop() ? 'Wave cerrada.' : 'Wave no estaba arrancada.'));

mcp.registerTool('wave_screenshot',{description:'Captura la ventana de Wave.'},
  async() => ({content:[{type:'image',data:await session.call('screenshot'),mimeType:'image/png'}]}));

for (const module of [interact,logs,backend]) module.register(mcp,session);
ios.register(mcp);

let closing = false;
async function shutdown() { if (closing) return; closing = true; await stop().catch(error => console.error(error)); process.exit(0); }
process.stdin.on('end',shutdown);
for (const signal of ['SIGINT','SIGTERM','SIGHUP']) process.on(signal,shutdown);
mcp.connect(new StdioServerTransport());
