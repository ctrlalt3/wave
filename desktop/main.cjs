const {app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, net, clipboard, safeStorage: rawSafeStorage, systemPreferences} = require('electron');
const {guardSafeStorage} = require('./touch-guard.cjs');
const safeStorage = guardSafeStorage({safeStorage: rawSafeStorage, systemPreferences});
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {serverURL, openLibrary, loadFolder, loadAll, isSystemRoot, inside, moveEntries, resolveTrack, resolveDirectory, editState, copyInto, embeddedCover} = require('./library.cjs');
const {audioResponse} = require('./audio-response.cjs');
const {CloudClient} = require('./cloud-client.cjs');
const {ServerLibrary, SpotifySearch} = require('./server-client.cjs');
const {Harmonic} = require('./harmonic.cjs');
const {SpotifyConnect} = require('./spotify-connect.cjs');
const {DeviceToken} = require('./device-token.cjs');
const {SyncEngine} = require('./sync-engine.cjs');
const {SyncScheduler} = require('./sync-scheduler.cjs');
const {describe: describeSync} = require('./sync-status.cjs');
const {SyncIndex, scopedPlan, preview: previewPlan, runPlan, scanLocal} = require('./sync-folders.cjs');
const {runTransfers} = require('./sync-transfer.cjs');
const sessions = require('./sync-sessions.cjs');
const {BeatportClient, ownedMatcher, parseBeatportUrl, normalizeName} = require('./beatport-client.cjs');
const {readSource, matchAll} = require('./playlist-convert.cjs');
const {which} = require('./harmonic.cjs');
const {AGENT_CHANNELS, AGENT_MUTATION_CHANNELS, confirmAgent} = require('./agent-channels.cjs');
const {startBridge} = require('./agent-bridge.cjs');
const {createJobSlots} = require('./job-slots.cjs');
const jobs = createJobSlots();
const {AstralReporter} = require('./astral-reporter.cjs');
const {AstralRelay} = require('./astral-relay.cjs');
protocol.registerSchemesAsPrivileged([{scheme:'wave-audio',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true,corsEnabled:true}}]);
const DEFAULT_SERVER = 'https://tulopetas.duckdns.org/wave/';
const UI_URL = pathToFileURL(path.join(__dirname,'ui/index.html')).href;
let win, agentWin, agentLoading, agentSession, bridge, source = 'server', config = {}, copying = false, editing = Promise.resolve();
let library = {root:'',tracks:[],folders:[],files:new Map(),state:{hidden:[],orders:{}}};
let deviceToken, server, spotify, harmonic, beatport, spotifyConnect, reporter, relay; const tray = new Map();
// Monitor: observa sin cambiar el comportamiento por defecto ante una excepción.
process.on('uncaughtExceptionMonitor',error=>{reporter?.capture({message:error?.message||String(error),stack:error?.stack,extra:{origin:'main'}}).catch(()=>{});});
process.on('unhandledRejection',error=>{reporter?.capture({message:error?.message||String(error),stack:error?.stack,extra:{origin:'main-rejection'}}).catch(()=>{});});
const configPath = () => path.join(app.getPath('userData'),'settings.json');
// Astral must never stop the app from starting: any failure leaves a no-op reporter.
let configLoaded = false, astral = {record(){return false;},suggest(){throw new Error('Astral no está disponible.');},setToken(){throw new Error('Astral no está disponible.');},updates:async()=>({count:0}),ack:async()=>{},start(){},log(){},status:()=>({enabled:false,hasToken:false})};
function astralOn() { if (!configLoaded) try { config = JSON.parse(require('node:fs').readFileSync(configPath(),'utf8')); } catch {} return typeof config.astral === 'boolean' ? config.astral : !app.isPackaged; }
try {
  astral = require('./astral.cjs').createReporter({dir:()=>path.join(app.getPath('userData'),'astral-queue'),tokenFile:()=>path.join(app.getPath('userData'),'astral-token'),enabled:astralOn,fetch:(...args)=>net.fetch(...args),safe:safeStorage,info:{app:'Wave Desktop',project:'wave',version:app.getVersion(),device:`${process.platform} ${process.arch} ${require('node:os').release()}`}});
  for (const level of ['warn','error']) { const original = console[level].bind(console); console[level] = (...args) => { try { astral.log(`${level}: ${args.map(String).join(' ')}`); } catch {} original(...args); }; }
} catch {}
// Polls the iPhone relay only if ASTRAL_TOKEN, RELAY_TOKEN and WAVE_RELAY_URL are set; failures never stop the app.
let iphonePoller = null;
// Tokens from the environment or, for an app opened from Finder, from userData/astral-relay.json.
const relayEnv = () => { try { return {...JSON.parse(require('node:fs').readFileSync(path.join(app.getPath('userData'),'astral-relay.json'),'utf8')), ...process.env}; } catch { return process.env; } };
try { iphonePoller = require('./relay-poller.cjs').createRelayPoller({env:relayEnv(),bearer:()=>{try{return deviceToken?.for(serverURL(relayEnv().WAVE_RELAY_URL||''));}catch{return '';}},fetch:(...args)=>net.fetch(...args),stateFile:()=>path.join(app.getPath('userData'),'astral-relay-seen.json')}); } catch {}
app.on('before-quit',()=>{ try { iphonePoller?.stop(); } catch {} });
let reporting = false;
function report(kind,error,extra) { if (reporting) return; reporting = true; try { astral.record(kind,error,{section:source,...extra}); } catch {} finally { reporting = false; } }
process.on('uncaughtException',error=>{ report('crash',error); try { dialog.showErrorBox('Wave',error?.message || String(error)); } catch {} });
process.on('unhandledRejection',reason=>report('bug',reason));
app.on('render-process-gone',(_event,_contents,details)=>{ if (details.reason !== 'clean-exit') report('crash',new Error(`render-process-gone: ${details.reason}`)); });
async function saveConfig() { await fs.writeFile(configPath(),JSON.stringify(config,null,2),{mode:0o600}); }
function sendTo(wc,channel,value) { if (wc && !wc.isDestroyed()) wc.send(channel,value); }
function broadcast(channel,value) { for (const w of [win,agentWin]) if (w && !w.isDestroyed()) sendTo(w.webContents,channel,value); }
// Los cambios de datos del agente llegan a todas las ventanas con la biblioteca ya cargada, fusionados en uno.
// La biblioteca solo viaja si la mutación la cambió (edit-state local); like, played, relocate y cloud-* van al servidor.
const changed = new Set(); let changedTimer, libraryChanged = false;
function dataChanged(name,args) {
  if (!AGENT_MUTATION_CHANNELS.has(name)) return; changed.add(name); clearTimeout(changedTimer);
  if (name === 'wave:move' || name === 'wave:edit-state' && args[0] === 'local') libraryChanged = true;
  changedTimer = setTimeout(()=>{broadcast('wave:data-changed',{channels:[...changed],...(libraryChanged&&{library:localState()})});changed.clear();libraryChanged=false;},150);
}
function send(channel,value) { sendTo(win?.webContents,channel,value); }
function cloudClient(signal){return new CloudClient(server,path.join(app.getPath('userData'),'cloud-library-'+require('node:crypto').createHash('sha256').update(config.server).digest('hex').slice(0,12)),signal);}
async function cloudJob(fn){const job=jobs.start('cloud');try{return await fn(job.signal);}finally{job.done();}}
// El progreso va a la ventana de quien lanzó el trabajo.
function progressTo(channel,value){sendTo((jobs.who()==='agent'?agentWin:win)?.webContents,channel,value);}
function localState() { library.tracks.forEach(t=>{t.cloudPath=library.root===cloudClient().root?t.relPath:path.basename(library.root)+'/'+t.relPath;}); return {folder:library.root,tracks:library.tracks,folders:library.folders,loadedFolders:[...(library.loadedFolders||[])],state:library.state,skipped:library.skipped}; }
function trayState() { return [...tray.values()].map(({id,name,filename})=>({id,name,filename})); }
let syncCtx = null, syncPending = null;
// Motor, índice y carpetas elegidas para el servidor actual (estado en userData/sync-<servidor>).
async function syncFor() {
  if (syncCtx?.base === server.base) return syncCtx;
  const dir = path.join(app.getPath('userData'),'sync-'+require('node:crypto').createHash('sha256').update(server.base).digest('hex').slice(0,12));
  if (!config.deviceId) { config.deviceId = require('node:crypto').randomUUID(); await saveConfig(); }
  const index = await new SyncIndex({dir}).load();
  const engine = await new SyncEngine({dir, deviceId:config.deviceId, apply:index.apply, request:(p,o)=>server.authFetch(server.url(p),o)}).load();
  // Un índice de una versión anterior no guardaba todas las rutas de cada canción: se pide la lista entera otra vez.
  if (!index.data.allPaths) { engine.state.cursor = 0; await engine.save(); index.data.server = {}; index.data.allPaths = true; await index.save(); }
  syncPending = null; return syncCtx = {base:server.base, index, engine};
}
// Borrados pendientes de las carpetas de la biblioteca y de las carpetas de sesión, en una sola lista.
async function syncPreview() {
  const {index, engine} = await syncFor();
  if (!index.folders.length && !index.data.sessions.length) throw new Error('Elige primero qué carpetas sincronizar.');
  await engine.pull();
  const plan = {deleteLocal:[], deleteRemote:[], keepModified:[], conflicts:[]}, local = new Map(), remote = new Map(), paused = [];
  let library_ = null;
  if (index.folders.length) {
    if (!library.root) throw new Error('Abre primero tu carpeta de música en este Mac.');
    const root = await fs.realpath(library.root).catch(() => { throw new Error('No encuentro tu carpeta de música. ¿Está conectado el disco?'); });
    const scanned = await scanLocal(root, index.folders, index.data.hashes);
    index.data.hashes = scanned.cache;
    const states = scopedPlan({server:index.data.server, base:index.data.base, local:scanned.local}, index.folders);
    for (const key of Object.keys(plan)) plan[key].push(...states.plan[key]);
    for (const [id, v] of states.local) local.set(id, v);
    for (const [id, v] of states.server) remote.set(id, v);
    library_ = {...states, root};
  }
  for (const session of index.data.sessions) {
    try {
      const found = sessions.deletions(session, await sessions.compare(session, index.data.server));
      for (const item of found.deleteLocal) { plan.deleteLocal.push(item); local.set(item.id, item); }
      for (const item of found.deleteRemote) { plan.deleteRemote.push(item); remote.set(item.id, item); }
    } catch (error) { if (error.code !== 'unavailable') throw error; paused.push(session.name); }
  }
  await index.save();
  const view = previewPlan(plan, {server:remote, local});
  syncPending = {plan, library:library_, id:view.planId};
  return {...view, paused};
}
async function syncConfirm(id) {
  const {index, engine} = await syncFor();
  if (!syncPending || syncPending.id !== id) throw new Error('El plan cambió. Vuelve a revisar los borrados.');
  const pending = syncPending; syncPending = null;
  const sessionOf = item => { const found = index.data.sessions.find(s => s.id === item.session); if (!found) throw new Error('Esa carpeta ya no está en Wave.'); return found; };
  const done = await runPlan(pending.plan, id, {
    deleteLocal: async item => {
      if (item.session) return sessions.deleteFromMac(sessionOf(item), item, file => shell.trashItem(file));
      const root = pending.library.root, file = path.join(root, ...item.path.split('/')); if (!inside(root, file)) throw new Error('Fuera de la biblioteca.'); const {local} = await scanLocal(root, [item.path.split('/')[0]], {}); const now = [...local.values()].find(e => e.path === item.path); if (!now || now.hash !== item.hash) throw new Error('Cambió en tu Mac; no se borra.'); await shell.trashItem(file);
    },
    deleteRemote: async item => {
      if (item.session) return sessions.deleteFromServer(sessionOf(item), item, op => engine.enqueue(op));
      // Si la canción está también en otra carpeta (p. ej. de sesión), se quita solo la ruta que se enseñó.
      const copies = index.data.server[item.id]?.aliases?.length > 1;
      await engine.enqueue({type:copies?'track.path.delete':'track.delete', entity_id:item.id, payload:{path:item.path}});
    },
  });
  if (pending.library) await index.commit(pending.library, done); else await index.save();
  syncScheduler?.changed(); pushSyncStatus(); return done;
}
// Estado visible (2.7) y arranque del programador: ciclo pull -> push al abrir, al volver a la ventana,
// tras cambios locales y cada 60 s; se pausa con la ventana oculta o sin red.
// Descargas y subidas del plan (no destructivas, sin confirmar). Los borrados siguen yendo por la vista previa.
const sessionState = new Map(); // id -> {deletions, failed, error}, del último ciclo
let sessionProgress = null; // {id, phase, done, total, name} de la carpeta que se está copiando
function setSessionProgress(value) { sessionProgress = value; send('wave:session-progress', value); }
// Una carpeta de sesión sin disco queda en pausa sin tocar nada; las demás siguen.
async function syncSessions() {
  const {index, engine} = await syncFor();
  const failed = [];
  for (const session of [...index.data.sessions]) {
    try {
      const done = await sessions.syncSession(session, {tracks:index.data.server, request:(p,o)=>server.authFetch(server.url(p),o), moveRemote:async(hash,from,to)=>{await engine.enqueue({type:'track.move',entity_id:hash,payload:{from,path:to}});await engine.push();},
        // Se guarda en cada transferencia: si se cierra Wave a medias, no vuelve a leer todo el disco.
        onProgress:p=>{setSessionProgress({id:session.id,...p});if(p.phase!=='scan')index.save().catch(()=>{});}});
      sessionState.set(session.id, {synced:true, deletions:done.deleteLocal.length+done.deleteRemote.length, failed:done.failed.length, error:done.failed[0]?.error});
      failed.push(...done.failed);
    } catch (error) { if (error.code !== 'unavailable') { failed.push({path:session.name, error:error.message}); sessionState.set(session.id, {failed:1, error:error.message}); } }
    finally { setSessionProgress(null); }
    await index.save();
  }
  return failed;
}
async function sessionList() {
  const {index} = await syncFor();
  return Promise.all(index.data.sessions.map(async s => ({id:s.id, name:s.name, path:s.path, available:await sessions.isAvailable(s), ...sessionState.get(s.id), progress:sessionProgress?.id===s.id?sessionProgress:null})));
}
async function addSessionFolders() {
  const result = await dialog.showOpenDialog(win,{title:'Elige tus carpetas de sesión',buttonLabel:'Añadir',properties:['openDirectory','multiSelections']});
  if (result.canceled) return sessionList();
  const {index} = await syncFor();
  syncPending = null;
  try { for (const folder of result.filePaths) await sessions.addSession(index.data.sessions, folder); }
  catch (error) {
    if (error.code === 'EROFS') throw new Error('No se puede añadir: el disco es de solo lectura.');
    if (error.code === 'EACCES' || error.code === 'EPERM') throw new Error('Wave no tiene permiso para usar esa carpeta. Dáselo en Ajustes del Sistema → Privacidad y seguridad → Archivos y carpetas.');
    throw error;
  }
  finally { await index.save(); syncScheduler?.changed(); }
  return sessionList();
}
// Quitarla de Wave no borra nada, ni en el Mac ni en el servidor.
async function removeSessionFolder(id) {
  const {index} = await syncFor();
  syncPending = null; sessionState.delete(id);
  index.data.sessions = index.data.sessions.filter(s => s.id !== id); await index.save();
  return sessionList();
}
// Peticiones de la sección Sesión. Un servidor sin actualizar responde 404 a estas rutas.
async function sessionApi(endpoint, body) {
  let response;
  try { response = await server.authFetch(server.url(endpoint), {signal:AbortSignal.timeout(25000), ...(body && {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})}); }
  catch { return {problem:'Sin conexión con el servidor.'}; }
  const data = await response.json().catch(() => null);
  if (response.status === 404 && !(body && data?.error)) return {problem:'Hay que actualizar el servidor Wave para usar esta parte.'};
  if (response.status === 401) return {problem:'El servidor no te reconoce. Da de alta este Mac en Ajustes.'};
  const reasons = {path_exists:'Ya hay un archivo con ese nombre.', bad_path:'Ese nombre no vale para una carpeta.', not_found:'Ese cambio ya no está en el historial.', not_available:'El servidor ya no conserva esa canción.', content_changed:'La copia guardada ha cambiado y no se puede restaurar.'};
  if (!response.ok || !data) return {problem:reasons[data?.error] || `El servidor devolvió un error (${response.status}).`};
  return {data};
}
const fileId = (...parts) => Buffer.from(parts.join('\n')).toString('base64url');
// La parte «En este Mac»: solo mira el disco, así que funciona sin conexión.
async function sessionLocal() {
  const {index} = await syncFor();
  return Promise.all(index.data.sessions.map(async s => {
    try {
      const {files, folders} = await sessions.listLocal(s);
      return {id:s.id, name:s.name, available:true, folders, files:files.map(f => { const id = fileId(s.id, f.path); return {...f, id, url:`wave-audio://session/${id}`}; })};
    } catch (error) { if (error.code !== 'unavailable') throw error; return {id:s.id, name:s.name, available:false, folders:[], files:[]}; }
  }));
}
async function sessionFile(id) {
  const {index} = await syncFor();
  const [sessionId, rel] = Buffer.from(String(id), 'base64url').toString().split('\n');
  const found = index.data.sessions.find(s => s.id === sessionId);
  if (!found || !rel || !await sessions.isAvailable(found)) throw new Error('Archivo no disponible.');
  return sessions.diskPath(found.path, rel);
}
async function sessionServer() {
  const {data, problem} = await sessionApi('api/session');
  if (problem) return {problem};
  if (!Array.isArray(data.files) || !Array.isArray(data.folders)) return {problem:'La respuesta del servidor no es válida.'};
  const {index} = await syncFor();
  const present = new Map((await sessionLocal()).filter(s => s.available).map(s => [s.id, new Set(s.files.map(f => f.path.toLowerCase()))]));
  const files = sessions.annotate(data.files.filter(f => typeof f.path === 'string' && f.path.startsWith(sessions.PREFIX + '/')), index.data.sessions, present).map(f => {
    // Se registra como canción del servidor para poder escucharla sin bajarla.
    const id = Buffer.from(f.path).toString('base64url');
    const encoded = f.path.split('/').map(encodeURIComponent).join('/');
    server.tracks.set(id, {id, relPath:f.path, remoteURL:server.url('music/' + encoded), cover:server.url('api/artwork/' + encoded)});
    return {...f, id, url:`wave-audio://server/${id}`};
  });
  return {folders:data.folders.filter(f => typeof f === 'string'), files};
}
async function sessionDownload(paths) {
  if (!Array.isArray(paths) || paths.length > 10000) throw new Error('Selección no válida.');
  const {index} = await syncFor();
  // Carpetas del servidor que este Mac aún no tiene: se pregunta dónde crearlas.
  const missing = [...new Set(paths.map(p => String(p).normalize('NFC').split('/'))
    .filter(p => p.length > 2 && p[0] === sessions.PREFIX && !index.data.sessions.some(s => s.name === p[1])).map(p => p[1]))];
  if (missing.length) {
    const result = await dialog.showOpenDialog(win,{title:`¿Dónde guardo ${missing.map(n => `«${n}»`).join(', ')}?`,message:`Elige dónde guardar ${missing.map(n => `«${n}»`).join(', ')}`,buttonLabel:'Guardar aquí',defaultPath:app.getPath('music'),properties:['openDirectory','createDirectory']});
    if (result.canceled) return 0;
    syncPending = null;
    try {
      for (const name of missing) {
        const picked = result.filePaths[0], own = path.basename(picked).normalize('NFC') === name;
        const dir = own ? picked : path.join(picked, folderName(name));
        await fs.mkdir(dir, {recursive:true});
        // Una carpeta que ya tenía cosas no se sube sin elegirla a propósito.
        if (!own && (await fs.readdir(dir)).some(item => !item.startsWith('.'))) throw new Error(`Ya hay una carpeta «${name}» con cosas ahí. Elige esa misma carpeta u otro sitio.`);
        const added = await sessions.addSession(index.data.sessions, dir);
        if (added.name !== name) throw new Error(`No puedo usar esa carpeta para «${name}»: Wave ya la conoce como «${added.name}».`);
      }
    } finally { await index.save(); syncScheduler?.changed(); }
  }
  const count = sessions.choose(index.data.sessions, paths);
  await index.save(); syncScheduler?.trigger();
  return count;
}
// `pick` son canciones o una carpeta de la biblioteca ({which, ids} o {which, folder}); sin él se eligen en el Finder.
async function sessionAddSongs(id, folder, pick) {
  const {index} = await syncFor();
  const found = index.data.sessions.find(s => s.id === id);
  if (!found || typeof folder !== 'string' || folder.split('/').some(part => part.startsWith('.'))) throw new Error('Elige una carpeta de sesión.');
  let done;
  if (pick) done = await addFromLibrary(found, folder, pick);
  else {
    const result = await dialog.showOpenDialog(win,{title:`Añadir canciones a «${folder.split('/').pop()||found.name}»`,buttonLabel:'Añadir',properties:['openFile','multiSelections'],filters:[{name:'Audio',extensions:['mp3','wav','flac','aiff','aif','m4a','aac','ogg','opus','webm']}]});
    if (result.canceled) return null;
    done = await sessions.addSongs(found, folder, result.filePaths);
  }
  // Los archivos copiados conservan su fecha, así que se pueden subir enseguida.
  syncScheduler?.changed(); return done;
}
// Las subcarpetas de la carpeta elegida se conservan dentro del destino.
async function addFromLibrary(found, folder, {which, ids, folder:picked}) {
  const done = {added:[], skipped:[], failed:[]};
  const add = async (sub, files) => { const r = await sessions.addSongs(found, [folder, sub].filter(Boolean).join('/'), files); for (const key of Object.keys(done)) done[key].push(...r[key]); };
  if (ids !== undefined && (!Array.isArray(ids) || !ids.length || ids.length > 10000)) throw new Error('Selección no válida.');
  if (which === 'local') {
    if (ids) await add('', await Promise.all(ids.map(trackId => resolveTrack(library, trackId))));
    else {
      const {files} = await sessions.walkFolder(await resolveDirectory(library, picked), fs);
      for (const item of files) await add(path.posix.dirname(item.path).replace(/^\.$/, ''), [item.file]);
    }
  } else if (which === 'server') {
    const wanted = [];
    if (ids) for (const trackId of ids) { const track = server.tracks.get(trackId); if (!track) throw new Error('Actualiza la biblioteca del servidor y vuelve a probar.'); wanted.push(['', track]); }
    else {
      if (!server.folders.some(f => f.path === picked)) throw new Error('Carpeta del servidor no válida.');
      for (const f of server.folders.filter(f => (f.path === picked || f.path.startsWith(picked + '/')) && f.directCount)) for (const track of await server.loadFolder(f.path)) wanted.push([f.path.slice(picked.length + 1), server.tracks.get(track.id)]);
    }
    // Del servidor primero se baja a un temporal y desde ahí se copia como cualquier archivo.
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'wave-session-'));
    try {
      for (const [sub, track] of wanted) {
        const name = path.basename(track.relPath), file = path.join(temp, name);
        try {
          const response = await server.authFetch(track.remoteURL, {signal:AbortSignal.timeout(300000)});
          if (!response.ok) throw new Error(`El servidor devolvió un error (${response.status}).`);
          await fs.writeFile(file, response.body);
        } catch (error) { done.failed.push({name, error:error.message}); continue; }
        await add(sub, [file]); await fs.rm(file, {force:true});
      }
    } finally { await fs.rm(temp, {recursive:true, force:true}); }
  } else if (which === 'session' && ids) await add('', await Promise.all(ids.map(sessionFile)));
  else throw new Error('Biblioteca no válida.');
  return done;
}
function folderName(name) {
  name = typeof name === 'string' ? name.trim().normalize('NFC') : '';
  if (!name || name.startsWith('.') || /[\/\\]/.test(name)) throw new Error('Escribe un nombre sin barras y que no empiece por punto.');
  return name;
}
// Primera carpeta de sesión sin pasar por el Finder: se crea en Música.
async function sessionNewRoot(name) {
  const dir = path.join(app.getPath('music'), folderName(name));
  const {index} = await syncFor();
  const known = index.data.sessions.find(s => s.name === path.basename(dir));
  if (known) {
    if (!await sessions.isAvailable(known)) throw new Error('Ya tienes una carpeta de Sesión con ese nombre, pero no la encuentro. Conecta el disco o pon otro nombre.');
    return known.id;
  }
  await fs.mkdir(dir, {recursive:true});
  // Una carpeta que ya tenía cosas no se sube sin elegirla a propósito.
  if ((await fs.readdir(dir)).some(item => !item.startsWith('.'))) throw new Error('Ya tienes una carpeta con ese nombre en Música. Pon otro nombre o añádela con «Añadir carpeta…».');
  const added = await sessions.addSession(index.data.sessions, dir);
  syncPending = null; await index.save(); syncScheduler?.changed();
  return added.id;
}
// Crea la carpeta en el servidor y, si cae dentro de una carpeta de este Mac, también aquí.
async function sessionCreateFolder(parent, name) {
  name = folderName(name);
  if (typeof parent !== 'string' || parent.split('/')[0] !== sessions.PREFIX) throw new Error('Carpeta no válida.');
  const full = `${parent}/${name}`, {index} = await syncFor();
  const found = index.data.sessions.find(s => full.startsWith(`${sessions.PREFIX}/${s.name}/`));
  let onMac = false;
  if (found && await sessions.isAvailable(found)) {
    await fs.mkdir(await sessions.diskPath(found.path, full.slice(`${sessions.PREFIX}/${found.name}/`.length)), {recursive:true}); onMac = true;
  }
  const {problem} = await sessionApi('api/session/folders', {path:full});
  if (problem && !onMac) throw new Error(problem);
  return {onMac, problem};
}
async function sessionHistory(before) {
  const {data, problem} = await sessionApi('api/session/history?limit=100' + (Number.isInteger(before) ? `&before=${before}` : ''));
  return problem ? {problem} : {events:Array.isArray(data.events) ? data.events : []};
}
async function sessionRestore(id) {
  const {data, problem} = await sessionApi('api/session/restore', {id});
  if (problem) throw new Error(problem);
  syncScheduler?.trigger(); return data;
}
async function syncTransfers() {
  const failedSessions = await syncSessions();
  const report = failed => { if (failed.length) throw new Error(`${failed.length} archivos no se pudieron transferir: ${failed[0].error}`); };
  const {index} = await syncFor();
  if (!index.folders.length || !library.root) return report(failedSessions);
  const root = await fs.realpath(library.root).catch(() => null); if (!root) return report(failedSessions);
  const {local, cache} = await scanLocal(root, index.folders, index.data.hashes);
  index.data.hashes = cache;
  const states = scopedPlan({server:index.data.server, base:index.data.base, local}, index.folders);
  const done = await runTransfers(states.plan, {root, request:(p,o)=>server.authFetch(server.url(p),o), convert:config.syncConvert||'off', tmpDir:path.join(app.getPath('temp'),'wave-convert'), sources:index.data.sources||{}});
  await index.markTransferred(done, states); pushSyncStatus();
  report([...failedSessions, ...done.failed]);
}
const syncRuntime = {running:false, error:null, online:true};
let syncScheduler = null, syncTimer = null;
async function syncSnapshot() {
  const {engine} = await syncFor();
  return describeSync({...syncRuntime, ...engine.status()});
}
async function pushSyncStatus() { try { send('wave:sync-status', await syncSnapshot()); } catch {} }
async function syncRun() {
  const {engine} = await syncFor();
  syncRuntime.running = true; syncRuntime.error = null; pushSyncStatus();
  try { await engine.cycle(); await syncTransfers(); }
  catch (error) { syncRuntime.error = error; throw error; }
  finally { syncRuntime.running = false; pushSyncStatus(); }
}
const syncVisible = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
// Engancha el scheduler a la ventana actual; se repite si macOS recrea la ventana en `activate`.
function attachSyncWindow() {
  if (!syncScheduler || !win) return;
  const w = win, refreshVisible = () => syncScheduler?.setVisible(syncVisible());
  for (const event of ['show','hide','minimize','restore']) w.on(event, refreshVisible);
  w.on('focus', () => syncScheduler?.focus());
  refreshVisible();
}
function startSync() {
  syncScheduler = new SyncScheduler({run:syncRun, onError:()=>{}});
  syncRuntime.online = net.isOnline(); syncScheduler.online = syncRuntime.online;
  attachSyncWindow();
  syncTimer = setInterval(() => { const now = net.isOnline(); if (now !== syncRuntime.online) { syncRuntime.online = now; syncScheduler.setOnline(now); pushSyncStatus(); } }, 5000);
  syncScheduler.start();
}
function setSource(next) {
  if (!['server','local','spotify','soundcloud','session','harmonic','downloads','settings'].includes(next)) throw new Error('Vista no válida.');
  source = next; sendTo(win?.webContents,'wave:source-changed',next);
}
async function scan(folder, keep = []) {
  // Una nueva lectura cancela la anterior: elegir carpeta nunca queda bloqueado.
  // Solo se lee la carpeta abierta (y las que ya estaban abiertas al actualizar); el resto, al navegar.
  const job = jobs.start('scan'), controller = {signal: job.signal};
  try {
    const next = await openLibrary(folder);
    for (const rel of keep) { if (controller.signal.aborted) break; if (rel && next.folders.some(f => f.path === rel)) await loadFolder(next, rel, {signal: controller.signal}).catch(() => {}); else if (rel) { const parts = rel.split('/'); for (let i = 1; i <= parts.length; i++) { const sub = parts.slice(0, i).join('/'); if (!next.folders.some(f => f.path === sub)) break; await loadFolder(next, sub, {signal: controller.signal}).catch(() => {}); } } }
    if (controller.signal.aborted) { const error = new Error('Lectura de la carpeta cancelada.'); error.name = 'AbortError'; throw error; }
    // Se recuerda en Recientes, pero no se abre al iniciar salvo que el usuario la marque.
    config.recentFolders = [next.root, ...(config.recentFolders || []).filter(f => f !== next.root)].slice(0, 8); await saveConfig(); library = next; return localState();
  } finally { job.done(); }
}
const keepLoaded = () => library.root && library.loadedFolders ? [...library.loadedFolders] : [];
async function loadLocalFolder(rel) {
  if (!library.root) throw new Error('Elige primero una carpeta de música.');
  if (typeof rel !== 'string') throw new Error('Carpeta no válida.');
  const parts = rel.split('/').filter(Boolean);
  for (let i = 0; i <= parts.length; i++) { const sub = parts.slice(0, i).join('/'); if (!library.folders.some(f => f.path === sub)) throw new Error('Carpeta no autorizada.'); await loadFolder(library, sub); }
  return localState();
}
async function loadLocalAll() {
  if (!library.root) throw new Error('Elige primero una carpeta de música.');
  const job = jobs.start('scan'), target = library;
  try { await loadAll(target, {signal: job.signal, onProgress: progress => progressTo('wave:scan-progress', {...progress, root: target.root})}); return localState(); }
  finally { job.done(); }
}
// Devuelve true si la llamada viene de la ventana del agente.
function trusted(event) {
  const agent = Boolean(agentWin && !agentWin.isDestroyed() && event.sender === agentWin.webContents);
  const owner = agent ? agentWin : win;
  if (!owner || event.sender !== owner.webContents || event.senderFrame !== owner.webContents.mainFrame || event.senderFrame.url !== UI_URL) throw new Error('Acceso no autorizado.');
  return agent;
}
const handlers = new Map();
async function runAgent(name,args) {
  if (!AGENT_CHANNELS.has(name)) throw new Error('canal no permitido para el agente');
  // Sin `pick` este handler abre un diálogo nativo.
  if (name === 'wave:session-add-songs' && !args[2]) throw new Error('canal no permitido para el agente');
  // Diálogo hoja sobre la ventana de la persona: no cambia su vista ni le roba el foco a otra app.
  await confirmAgent(name,args,async text=>{if(!win||win.isDestroyed())return false;const {response}=await dialog.showMessageBox(win,{type:'question',buttons:['Permitir','Cancelar'],defaultId:1,cancelId:1,...text});return response===0;});
  const result = await jobs.as('agent',()=>handlers.get(name)(...args)); dataChanged(name,args); return result;
}
function handle(name,fn) { handlers.set(name,fn); ipcMain.handle(name,async(event,...args)=>trusted(event)?runAgent(name,args):fn(...args)); }
function serialize(fn) { const result = editing.then(fn); editing = result.catch(()=>{}); return result; }
function xml(value) { return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;'); }
async function addToTray(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 10000) throw new Error('Selecciona canciones de tu Mac.');
  const items = [];
  for (const id of new Set(ids)) {
    const track = library.tracks.find(item=>item.id===id); if (!track) throw new Error('Canción no válida.');
    const file = await resolveTrack(library,id); items.push({...track,file,root:library.root});
  }
  for (const item of items) tray.set(item.id,item);
  // Finder-compatible file list; the in-app tray also supports repeated pastes.
  if (process.platform === 'darwin') {
    const plist = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><array>${items.map(item=>`<string>${xml(item.file)}</string>`).join('')}</array></plist>`;
    clipboard.clear(); clipboard.writeBuffer('NSFilenamesPboardType',Buffer.from(plist));
  } else clipboard.writeText(items.map(item=>item.file).join('\n'));
  broadcast('wave:tray',trayState()); return trayState();
}
async function paste(options = {}) {
  if (copying) throw new Error('Ya se están copiando canciones.');
  if (!tray.size) throw new Error('La bandeja está vacía.');
  let destination;
  if (options.choose) {
    const result = await dialog.showOpenDialog(win,{title:'Pegar canciones en una carpeta',defaultPath:library.root || app.getPath('music'),properties:['openDirectory']});
    if (result.canceled) return null; destination = result.filePaths[0];
  } else destination = await resolveDirectory(library,options.folder || '');
  copying = true;
  try { const result = await copyInto([...tray.values()],destination); const updated = library.root ? await scan(library.root, keepLoaded()) : null; return {...result,library:updated}; }
  finally { copying = false; }
}
async function createWindow() {
  win = new BrowserWindow({width:1380,height:900,minWidth:940,minHeight:650,title:'Wave',frame:false,backgroundColor:'#f7f6f3',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
  if (process.platform === 'darwin') win.setWindowButtonVisibility(false);
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',event=>event.preventDefault());
  win.on('swipe',(_event,direction)=>{if(direction==='left'||direction==='right')sendTo(win.webContents,'wave:navigate-request',{delta:direction==='right'?-1:1});});
  win.on('app-command',(_event,command)=>{if(command==='browser-backward'||command==='browser-forward')sendTo(win.webContents,'wave:navigate-request',{delta:command==='browser-backward'?-1:1});});
  win.on('closed',()=>{win=null;destroyAgentWindow();});await win.loadFile(path.join(__dirname,'ui/index.html'));
}
// Ventana del agente: perezosa, fuera de pantalla, sin foco, sin audio ni red. Solo existe con el puente conectado.
function getAgentWindow() {
  if (agentWin && !agentWin.isDestroyed()) return Promise.resolve(agentWin);
  agentLoading ||= (async()=>{
    const w = new BrowserWindow({show:false,focusable:false,width:1380,height:900,webPreferences:{preload:path.join(__dirname,'preload.cjs'),partition:'persist:wave-agent',contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:true,additionalArguments:['--wave-agent']}});
    w.webContents.setAudioMuted(true); w.webContents.setFrameRate(10);
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',event=>event.preventDefault());
    w.on('closed',()=>{if(agentWin===w)agentWin=null;});
    agentWin = w; await w.loadFile(path.join(__dirname,'ui/index.html')); return w;
  })().finally(()=>{agentLoading=null;});
  return agentLoading;
}
function destroyAgentWindow() { if (agentWin && !agentWin.isDestroyed()) agentWin.destroy(); agentWin = null; }
const inPage = (wc,code) => wc.executeJavaScript(code,true);
const agentOps = {
  invoke: runAgent,
  // Solo lectura: expresiones sin efectos sobre la ventana de la persona.
  personState: async()=>({source,folder:config.folder||'',...(win?await inPage(win.webContents,'({scroll:document.scrollingElement?.scrollTop||0,selection:String(getSelection())})'):{})}),
  snapshot: (wc,req)=>inPage(wc,`(()=>{const root=document.querySelector(${JSON.stringify(req.selector||'body')});return root?{title:document.title,text:root.innerText.slice(0,20000),buttons:[...root.querySelectorAll('button')].map(b=>b.innerText||b.title).slice(0,200)}:null})()`),
  navigate: async(wc,req)=>{
    if(req.source)sendTo(wc,'wave:source-changed',req.source);
    else if(req.step===-1||req.step===1)sendTo(wc,'wave:navigate-request',{delta:req.step});
    else throw new Error('Navegación no soportada.');
    return {ok:true};
  },
  click: async(wc,req)=>{
    const at=await inPage(wc,`(()=>{const sel=${JSON.stringify(req.selector||'')},text=${JSON.stringify(req.text||'')};const el=sel?document.querySelector(sel):[...document.querySelectorAll('button,[role=button],li,tr,a')].find(e=>e.innerText?.trim()===text);if(!el)return null;const r=el.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    if(!at)throw new Error('Elemento no encontrado.');
    for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...at,button:'left',clickCount:1});
    return {ok:true};
  },
  type: async(wc,req)=>{
    if(req.selector&&!await inPage(wc,`(()=>{const el=document.querySelector(${JSON.stringify(req.selector)});if(!el)return false;el.focus();return true})()`))throw new Error('Elemento no encontrado.');
    await wc.insertText(String(req.text));
    if(req.enter)for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Enter'});
    return {ok:true};
  },
};
app.whenReady().then(async()=>{
  try { config = JSON.parse(await fs.readFile(configPath(),'utf8')); } catch { config = {}; }
  configLoaded = true;
  try { config.server = serverURL(config.server || DEFAULT_SERVER); } catch { config.server = DEFAULT_SERVER; }
  // Migración: la carpeta fija anterior pasa a Recientes; nada se abre solo salvo la marcada.
  if (config.folder) { if (!isSystemRoot(config.folder)) config.recentFolders = [config.folder, ...(config.recentFolders || []).filter(f => f !== config.folder)].slice(0, 8); delete config.folder; await saveConfig(); }
  if (config.defaultFolder && isSystemRoot(config.defaultFolder)) { delete config.defaultFolder; await saveConfig(); }
  config.recentFolders = (config.recentFolders || []).filter(f => typeof f === 'string' && !isSystemRoot(f));
  await safeStorage.unlock('Desbloquear Wave y su acceso guardado');
  deviceToken = await new DeviceToken({userData:app.getPath('userData'),safeStorage}).load();
  const newServer = base => { const next = new ServerLibrary(base,(...args)=>net.fetch(...args),()=>deviceToken.for(next.base)); return next; };
  server = newServer(config.server); spotify = new SpotifySearch(server,(...args)=>net.fetch(...args));
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));session.defaultSession.setPermissionCheckHandler(()=>false);
  // Sin esta cabecera WebAudio (ecualizador) recibe silencio.
  const allowAudio=response=>{const headers=new Headers(response.headers);headers.set('Access-Control-Allow-Origin','*');return new Response(response.body,{status:response.status,headers});};
  const waveAudio=async request=>{
    try {
      if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:403});
      const url = new URL(request.url); const id = url.pathname.slice(1);
      if (url.hostname === 'library') return await audioResponse(await resolveTrack(library,id),request);
      if (url.hostname === 'session') return await audioResponse(await sessionFile(id),request);
      if (url.hostname === 'harmonic') return await audioResponse(harmonic.resolve(id),request);
      if (url.hostname === 'preview') { if (process.env.WAVE_TRACE) global.__previewRequests=(global.__previewRequests||0)+1; const sample = beatport?.sampleUrl(id); if (!sample) return new Response(null,{status:404}); const headers = {}; const range = request.headers.get('range'); if (range) headers.Range = range; return await net.fetch(sample,{method:request.method,headers,signal:request.signal}); }
      if (url.hostname === 'soundcloud') {
        const headers = {}; const range=request.headers.get('range');if(range)headers.Range=range;
        return await server.soundcloudStream(id,{method:request.method,headers,signal:request.signal});
      }
      if (url.hostname === 'server') {
        const track = server.tracks.get(id); if (!track) return new Response(null,{status:404});
        const headers = {}; const range=request.headers.get('range');if(range)headers.Range=range;
        return await server.authFetch(track.remoteURL,{method:request.method,headers,signal:request.signal});
      }
      return new Response(null,{status:403});
    } catch { return new Response('Archivo no disponible',{status:404}); }
  };
  const audio=async request=>allowAudio(await waveAudio(request));
  protocol.handle('wave-audio',audio);
  agentSession = session.fromPartition('persist:wave-agent');
  agentSession.protocol.handle('wave-audio',audio);
  agentSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_details,callback)=>callback({cancel:true}));
  agentSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));agentSession.setPermissionCheckHandler(()=>false);
  handle('wave:waveform-audio',async(which,id)=>{
    const limit=32*1024*1024;
    if(which==='local'){
      const file=await resolveTrack(library,id);const info=await fs.stat(file);
      if(info.size>limit)throw new Error('La onda está disponible para archivos de hasta 32 MB.');
      return new Uint8Array(await fs.readFile(file));
    }
    if(which==='harmonic'||which==='session'){
      const file=which==='session'?await sessionFile(id):harmonic.resolve(id);const info=await fs.stat(file);
      if(info.size>limit)throw new Error('La onda está disponible para archivos de hasta 32 MB.');
      return new Uint8Array(await fs.readFile(file));
    }
    if(which!=='server')throw new Error('Biblioteca no válida.');
    const track=server.tracks.get(id);if(!track)throw new Error('Canción no disponible.');
    const response=await server.authFetch(track.remoteURL,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error('No se pudo cargar el audio para la onda.');
    const reader=response.body.getReader();const parts=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw new Error('La onda está disponible para archivos de hasta 32 MB.');parts.push(value);}}
    finally{await reader.cancel();}
    const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;
  });
  handle('wave:window-control',command=>{
    if(command==='close')win.close();else if(command==='minimize')win.minimize();else if(command==='maximize'){if(win.isFullScreen())win.setFullScreen(false);else if(win.isMaximized())win.unmaximize();else win.maximize();}else throw new Error('Control no válido.');
  });
  handle('wave:volumes',async()=>{
    const roots=process.platform==='darwin'?['/Volumes']:process.platform==='linux'?['/media/'+require('node:os').userInfo().username,'/mnt','/run/media/'+require('node:os').userInfo().username]:[];
    const volumes=[];
    for(const root of roots){try{for(const entry of await fs.readdir(root,{withFileTypes:true})){const folder=path.join(root,entry.name);try{if((await fs.realpath(folder))==='/')continue;if((await fs.stat(folder)).isDirectory())volumes.push({name:entry.name,path:folder});}catch{}}}catch{}}
    return volumes;
  });
  handle('wave:open-volume',async folder=>{
    const roots=process.platform==='darwin'?['/Volumes']:['/media','/mnt','/run/media'];
    if(typeof folder!=='string'||!roots.some(root=>path.dirname(folder)===root||path.dirname(path.dirname(folder))===root))throw new Error('Almacenamiento no válido.');
    return scan(folder);
  });
  handle('wave:artwork',async(which,id)=>{
    if(which==='server'){const track=server.tracks.get(id),cover=track?.cover||track?.artwork;return cover?server.artwork(cover):'';}
    if(which==='preview'){const image=beatport?.images.get(String(id).replace(/^bp/,''))||'';return /^https:\/\/geo-media\.beatport\.com\//.test(image)?image:'';}
    if(which!=='local'&&which!=='harmonic'&&which!=='session')throw new Error('Biblioteca no válida.');
    const file=which==='session'?await sessionFile(id):which==='harmonic'?harmonic.resolve(id):await resolveTrack(library,id);
    const embedded=await embeddedCover(file);if(embedded)return embedded;
    for(const name of ['cover.jpg','folder.jpg','cover.png','folder.png']){try{const cover=path.join(path.dirname(file),name),real=await fs.realpath(cover);if(which==='local'&&!real.startsWith(library.root+path.sep))continue;if(which==='harmonic'&&path.dirname(real)!==path.dirname(file))continue;const info=await fs.stat(real);if(info.size>5*1024*1024)continue;return `data:image/${name.endsWith('.png')?'png':'jpeg'};base64,${(await fs.readFile(real)).toString('base64')}`;}catch{}}
    return '';
  });
  const folderPrefs=()=>({defaultFolder:config.defaultFolder||'',recentFolders:config.recentFolders||[]});
  handle('wave:state',()=>({server:config.server,...folderPrefs(),source,local:localState(),tray:trayState()}));
  handle('wave:folder-prefs',folderPrefs);
  handle('wave:set-default-folder',async on=>{if(on){if(!library.root)throw new Error('Abre primero una carpeta.');config.defaultFolder=library.root;}else delete config.defaultFolder;await saveConfig();return folderPrefs();});
  handle('wave:open-recent',folder=>{if(!(config.recentFolders||[]).includes(folder))throw new Error('Carpeta no válida.');return scan(folder);});
  handle('wave:forget-recent',async folder=>{config.recentFolders=(config.recentFolders||[]).filter(f=>f!==folder);if(config.defaultFolder===folder)delete config.defaultFolder;await saveConfig();return folderPrefs();});
  handle('wave:source',setSource);
  handle('wave:astral-status',()=>astral.status());
  handle('wave:astral-config',async({enabled,token,clearToken})=>{
    if(typeof enabled!=='boolean')throw new Error('Ajuste no válido.');
    if(clearToken===true)astral.setToken('');else if(typeof token==='string'&&token.trim())astral.setToken(token);
    config.astral=enabled;await saveConfig();astral.start();return astral.status();
  });
  handle('wave:astral-report',payload=>{if(payload&&typeof payload==='object')report('bug',{name:String(payload.name||'Error').slice(0,100),message:String(payload.message||'').slice(0,2000),stack:String(payload.stack||'').slice(0,16384)},{origin:'renderer'});});
  handle('wave:astral-suggest',(text,section)=>astral.suggest(text,section));
  handle('wave:astral-updates',()=>astral.updates());
  handle('wave:astral-ack',()=>astral.ack());
  handle('wave:folder',async()=>{const result=await dialog.showOpenDialog(win,{title:'Selecciona tu carpeta de música',defaultPath:library.root||config.recentFolders?.[0]||app.getPath('music'),properties:['openDirectory','createDirectory']});return result.canceled?null:scan(result.filePaths[0]);});
  handle('wave:refresh',()=>library.root?scan(library.root,keepLoaded()):config.defaultFolder?scan(config.defaultFolder):localState());
  handle('wave:local-folder',rel=>loadLocalFolder(rel));
  handle('wave:move',(entries,dest)=>serialize(async()=>{if(!library.root)throw new Error('Abre primero una carpeta de música.');if(typeof dest!=='string')throw new Error('Destino no válido.');const results=await moveEntries(library,entries,dest);const keep=[...new Set([...keepLoaded(),dest])];return {results,library:await scan(library.root,keep)};}));
  handle('wave:local-all',()=>loadLocalAll());
  const applyServer=async value=>{const next=serverURL(value);config.server=next;await saveConfig();server=newServer(next);spotify=new SpotifySearch(server,(...args)=>net.fetch(...args));return next;};
  handle('wave:server',async value=>{const next=await applyServer(value);setSource('server');return next;});
  // Solo para el agente (sin ipcMain): cambian la configuración sin mover la vista de la persona; confirmAgent ya preguntó.
  handlers.set('wave:set-server',value=>applyServer(value));
  handlers.set('wave:set-folder',folder=>{if(typeof folder!=='string'||!path.isAbsolute(folder))throw new Error('Carpeta no válida.');return scan(folder);});
  reporter=new AstralReporter({dir:app.getPath('userData'),fetch:(...args)=>net.fetch(...args),token:()=>process.env.ASTRAL_TOKEN||config.astralToken});
  handle('wave:astral-error',error=>{if(error&&typeof error==='object')return reporter.capture({message:error.message,stack:error.stack,extra:{origin:'renderer',...(error.extra&&typeof error.extra==='object'?error.extra:{})}});return false;});
  handle('wave:relay-updates',()=>reporter.updates());
  handle('wave:relay-ack',ids=>reporter.ack(ids));
  // Errores del iPhone vía relay de Wave (D10): solo con ASTRAL_TOKEN, RELAY_READ_TOKEN y WAVE_RELAY_URL.
  let relayBase='';try{relayBase=serverURL(process.env.WAVE_RELAY_URL||'');}catch{}
  relay=new AstralRelay({dir:app.getPath('userData'),reporter,base:relayBase,relayToken:process.env.RELAY_READ_TOKEN,publishToken:process.env.RELAY_PUBLISH_TOKEN||'',bearer:()=>deviceToken.for(relayBase),fetch:(...args)=>net.fetch(...args)});relay.start();
  // El código de informes del iPhone nunca llega a la interfaz: solo se copia al portapapeles.
  handle('wave:relay-copy-available',()=>Boolean(process.env.RELAY_TOKEN));
  handle('wave:relay-copy',()=>{if(!process.env.RELAY_TOKEN)throw new Error('Este Mac no tiene código de informes.');clipboard.writeText(process.env.RELAY_TOKEN);return true;});
  handle('wave:enroll-status',()=>({enrolled:Boolean(deviceToken.for(server.base))}));
  handle('wave:enroll',async code=>{if(typeof code!=='string'||!/^[A-Za-z0-9-]{4,32}$/.test(code.trim()))throw new Error('El código no es válido.');const token=await server.enroll(code,os.hostname().slice(0,60)||'Mac');await deviceToken.save(server.base,token);return {enrolled:true};});
  handle('wave:sync-folders',async()=>{const {index}=await syncFor();const {folders}=await server.loadFolders();return {available:folders.filter(f=>f.parent===''&&f.path!==sessions.PREFIX).map(f=>({name:f.path,count:f.count})),selected:index.folders};});
  handle('wave:sync-status',()=>syncSnapshot());
  handle('wave:sync-now',async()=>{syncScheduler?.trigger();return syncSnapshot();});
  handle('wave:sync-folders-set',async folders=>{if(!Array.isArray(folders))throw new Error('Selección no válida.');const {index}=await syncFor();syncPending=null;return index.setFolders(folders);});
  handle('wave:sync-preview',()=>syncPreview());
  handle('wave:session-list',()=>sessionList());
  handle('wave:session-add',()=>addSessionFolders());
  handle('wave:session-remove',id=>removeSessionFolder(id));
  handle('wave:session-local',()=>sessionLocal());
  handle('wave:session-server',()=>sessionServer());
  handle('wave:session-download',paths=>sessionDownload(paths));
  handle('wave:session-add-songs',(id,folder,pick)=>sessionAddSongs(id,folder,pick));
  handle('wave:session-new-root',name=>sessionNewRoot(name));
  handle('wave:session-create-folder',(parent,name)=>sessionCreateFolder(parent,name));
  handle('wave:session-history',before=>sessionHistory(before));
  handle('wave:session-restore',id=>sessionRestore(id));
  handle('wave:sync-confirm',id=>serialize(()=>syncConfirm(id)));
  handle('wave:enroll-forget',async()=>{await deviceToken.clear();return {enrolled:false};});
  handle('wave:cloud-upload',()=>serialize(()=>cloudJob(async signal=>{if(library.lazy)await loadAll(library,{signal,onProgress:progress=>progressTo('wave:scan-progress',{...progress,root:library.root})});return cloudClient(signal).upload(library);})));
  handle('wave:cloud-download',()=>serialize(()=>cloudJob(async signal=>{const client=cloudClient(signal);await client.recover();const result=await client.download();return {...result,library:await scan(client.root)};})));
  handle('wave:cloud-cancel',()=>jobs.cancel('cloud'));
  handle('wave:cloud-undo-local',()=>serialize(async()=>{const client=cloudClient();await client.undo();return scan(client.root);}));
  handle('wave:cloud-history',()=>server.request('api/cloud/history'));
  handle('wave:cloud-undo',id=>serialize(()=>cloudClient().post('api/cloud/undo/'+id)));
  handle('wave:likes',()=>server.request('api/likes'));
  handle('wave:like',(track,liked)=>serialize(()=>{if(typeof track!=='string'||typeof liked!=='boolean')throw new Error('Favorito no válido.');return cloudClient().post('api/like',{track,liked});}));
  handle('wave:relocate',(track,folder)=>serialize(()=>cloudClient().post('api/cloud/relocate',{track,folder})));
  handle('wave:server-folders',()=>server.loadFolders());
  handle('wave:server-tracks',folder=>folder==='*'?server.loadAll():server.loadFolder(folder));
  handle('wave:edit-state',(which,operation)=>serialize(()=>which==='local'?editState(library,operation):which==='server'?server.edit(operation):Promise.reject(new Error('Biblioteca no válida.'))));
  handle('wave:played',id=>server.played(id));
  handle('wave:sources',()=>server.sources());
  handle('wave:source-configure',(folder,changes)=>server.configureSource(folder,changes||{}));
  handle('wave:source-refresh',folder=>server.refreshSource(folder));
  handle('wave:soundcloud-search',query=>server.soundcloudSearch(query));
  handle('wave:soundcloud-set',id=>server.soundcloudSet(id));
  handle('wave:soundcloud-follow',(url,title)=>server.soundcloudFollow(url,title));
  handle('wave:soundcloud-open',url=>{if(typeof url!=='string'||!/^https:\/\/soundcloud\.com\/[\w\/-]+$/.test(url))throw new Error('Enlace de SoundCloud no válido.');return shell.openExternal(url);});
  handle('wave:source-changes',async since=>({...await server.sourceChanges(since),server:server.base}));
  handle('wave:copy',addToTray);
  handle('wave:clipboard-command',command=>{if(!['copy','paste','selectAll'].includes(command))throw new Error('Acción no válida.');win.webContents[command]();});
  handle('wave:tray-remove',id=>{if(id===null)tray.clear();else tray.delete(id);broadcast('wave:tray',trayState());return trayState();});
  handle('wave:paste',options=>serialize(()=>paste(options)));
  handle('wave:reveal',async id=>shell.showItemInFolder(await resolveTrack(library,id)));
  harmonic=new Harmonic({userData:app.getPath('userData'),config:()=>config,saveConfig,send});
  const pickFolder=async title=>{const result=await dialog.showOpenDialog(win,{title,defaultPath:harmonic.settings().downloadDir,properties:['openDirectory','createDirectory']});return result.canceled?null:result.filePaths[0];};
  handle('wave:harmonic-status',()=>harmonic.status());
  handle('wave:harmonic-pick',async kind=>{
    const result=await dialog.showOpenDialog(win,kind==='files'?{title:'Añadir canciones al análisis',defaultPath:harmonic.settings().downloadDir,properties:['openFile','multiSelections'],filters:[{name:'Audio',extensions:['mp3','wav','flac','aiff','aif','m4a','ogg']}]}:{title:'Añadir carpeta al análisis',defaultPath:harmonic.settings().downloadDir,properties:['openDirectory','multiSelections']});
    return result.canceled?[]:harmonic.expand(result.filePaths);
  });
  handle('wave:harmonic-drop',paths=>{if(!Array.isArray(paths)||paths.length>5000)throw new Error('Selección no válida.');return harmonic.expand(paths.filter(p=>typeof p==='string'));});
  handle('wave:harmonic-from-library',async ids=>{
    if(!library.root)throw new Error('Elige primero tu carpeta en «Música de este Mac».');
    const list=Array.isArray(ids)&&ids.length?ids:library.tracks.map(track=>track.id);const files=[];
    for(const id of list.slice(0,20000)){try{files.push(await resolveTrack(library,id));}catch{}}
    return harmonic.describe(files);
  });
  handle('wave:harmonic-analyze',(ids,force)=>harmonic.analyze(ids,Boolean(force)));
  handle('wave:harmonic-edit',(id,field,value)=>harmonic.edit(id,field,value));
  handle('wave:track-wave',async(which,id)=>{const file=which==='harmonic'?harmonic.resolve(id):which==='local'?await resolveTrack(library,id):null;if(!file)throw new Error('Onda no disponible para esta fuente.');return harmonic.waveFor(file);});
  handle('wave:harmonic-export',(ids,options)=>harmonic.exportTracks(ids,options,()=>pickFolder('Carpeta de destino para los AIFF')));
  handle('wave:harmonic-cancel',kind=>harmonic.cancel(kind==='download'?'download':'analyze'));
  handle('wave:harmonic-reveal',id=>shell.showItemInFolder(harmonic.resolve(id)));
  handle('wave:harmonic-open-folder',async target=>{const s=harmonic.settings();const folder=target==='downloads'?s.downloadDir:target;if(typeof folder!=='string'||!path.isAbsolute(folder))throw new Error('Carpeta no válida.');const error=await shell.openPath(folder);if(error)throw new Error(error);});
  handle('wave:harmonic-setting',async key=>{const folder=await pickFolder(key==='engineDir'?'Carpeta del motor DJ Harmonic':key==='beatportDir'?'Carpeta de beatportdl':'Carpeta de descargas');return folder?harmonic.setSetting(key,folder):harmonic.status();});
  handle('wave:harmonic-workers',value=>harmonic.setWorkers(value));
  beatport=new BeatportClient({credentialsDir:()=>harmonic.settings().beatportDir,fetch:(...args)=>net.fetch(...args)});
  // «Ya la tienes»: carpeta de descargas, destino de beatportdl y biblioteca local abierta.
  const owned=async()=>ownedMatcher([harmonic.settings().downloadDir,library.root].filter(Boolean));
  const markOwned=async tracks=>{const has=await owned();return tracks.map(track=>({...track,owned:has(track)}));};
  handle('wave:bp-search',async(query,type)=>{const result=await beatport.search(query,type);if(result.type==='tracks')result.items=await markOwned(result.items);return result;});
  handle('wave:sp-library',async id=>{const result=await server.spotifyTracks(String(id));if(!result.tracks)return result;const has=await owned();return {...result,tracks:result.tracks.map(track=>({...track,onMac:has({title:track.name,mix:'',artists:track.artists||[]})}))};});
  handle('wave:sp-library-connect',async()=>shell.openExternal(await server.spotifyConnectURL()));
  handle('wave:bp-mine',()=>beatport.myPlaylists());
  handle('wave:bp-contents',async target=>{if(!target||typeof target!=='object'||!Number.isInteger(target.id))throw new Error('Contenido no válido.');const result=await beatport.contents({type:String(target.type),id:target.id});return {...result,source:'beatport',tracks:await markOwned(result.tracks)};});
  // Pasar a Beatport: leer la playlist de origen, buscar cada canción y crear la playlist en Beatport.
  let convertController=null;
  handle('wave:cv-read',async url=>{
    if(typeof url!=='string'||url.length>2000)throw new Error('Enlace no válido.');
    convertController?.abort();const controller=new AbortController();convertController=controller;
    try{return await readSource(url,{spotifyConnect,fetch:(...args)=>net.fetch(...args),ytdlpPath:which('yt-dlp'),signal:controller.signal,onProgress:progress=>send('wave:convert',{type:'read',...progress})});}
    finally{if(convertController===controller)convertController=null;}
  });
  handle('wave:cv-match',async tracks=>{
    if(!Array.isArray(tracks)||!tracks.length||tracks.length>1000)throw new Error('Lista no válida.');
    const clean=tracks.map(t=>({key:String(t?.key||''),title:String(t?.title||'').slice(0,300),mix:String(t?.mix||'').slice(0,200),artists:(Array.isArray(t?.artists)?t.artists:[]).map(String).slice(0,10)}));
    convertController?.abort();const controller=new AbortController();convertController=controller;const has=await owned();
    const mark=result=>({...result,match:result.match&&{...result.match,owned:has(result.match)},candidates:result.candidates.map(c=>({...c,owned:has(c)}))});
    try{const {results,cancelled}=await matchAll(beatport,clean,{signal:controller.signal,onItem:(index,result)=>send('wave:convert',{type:'match',index,result:mark(result)})});return {results:results.map(r=>r&&mark(r)),cancelled};}
    finally{if(convertController===controller)convertController=null;}
  });
  handle('wave:cv-cancel',()=>{const active=Boolean(convertController);convertController?.abort();return active;});
  handle('wave:bp-create-playlist',(name,ids)=>{if(typeof name!=='string'||!Array.isArray(ids)||ids.length>2000)throw new Error('Playlist no válida.');return beatport.createPlaylist(name,ids);});
  handle('wave:open-beatport',url=>{if(typeof url!=='string'||!/^https:\/\/www\.beatport\.com\/(library\/playlists|track)\/[\w/-]+$/.test(url))throw new Error('Enlace de Beatport no válido.');return shell.openExternal(url);});
  handle('wave:link-preview',async url=>{
    if(typeof url!=='string'||!/^https?:\/\//i.test(url))throw new Error('Enlace no válido.');
    if(parseBeatportUrl(url)){const result=await beatport.contents(url);return {...result,source:'beatport',tracks:await markOwned(result.tracks)};}
    const result=await harmonic.preview(url);const has=await owned();
    const tracks=result.items.map((item,i)=>({id:'x'+i,title:item.title,mix:'',artists:item.uploader?[item.uploader]:[],bpm:0,camelot:'',genre:'',length:(item.duration||0)*1000,sample:false,image:item.image||'',url:item.url,owned:has({title:item.title,mix:'',artists:[]})}));
    return {title:result.title||url,kind:/soundcloud/i.test(url)?'SoundCloud':'Enlace',source:'link',tracks};
  });
  spotifyConnect=new SpotifyConnect({userData:app.getPath('userData'),config:()=>config,saveConfig,openExternal:url=>shell.openExternal(url),fetch:(...args)=>net.fetch(...args),safeStorage});
  handle('wave:sp-status',()=>spotifyConnect.status());
  handle('wave:sp-client-id',id=>spotifyConnect.setClientId(id));
  handle('wave:sp-connect',()=>spotifyConnect.connect());
  handle('wave:sp-disconnect',()=>spotifyConnect.disconnect());
  handle('wave:sp-devices',()=>spotifyConnect.devices());
  handle('wave:sp-state',()=>spotifyConnect.state());
  handle('wave:sp-play',options=>spotifyConnect.play(options&&typeof options==='object'?options:{}));
  handle('wave:sp-control',(action,value)=>spotifyConnect.control(String(action),value));
  handle('wave:sp-playlists',()=>spotifyConnect.playlists());
  handle('wave:sp-open-app',()=>shell.openExternal('spotify:'));
  handle('wave:download',urls=>harmonic.download(urls));
  handle('wave:spotify-status',()=>server.request('api/spotify/status'));
  handle('wave:spotify-search',(query,offset,market)=>spotify.search(query,offset,market));
  handle('wave:open-spotify',url=>{
    if(typeof url!=='string'||!/^https:\/\/open\.spotify\.com\/(?:track\/[A-Za-z0-9]+(?:\?.*)?|search\/[^\r\n]*)$/.test(url))throw new Error('Enlace de Spotify no válido.');return shell.openExternal(url);
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'Wave',submenu:[{role:'about'},{label:'Ajustes…',accelerator:'CmdOrCtrl+,',click:()=>setSource('settings')},{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'},{type:'separator'},{role:'quit'}]},
    {label:'Biblioteca',submenu:[{label:'Servidor Wave',accelerator:'CmdOrCtrl+1',click:()=>setSource('server')},{label:'Música de este Mac',accelerator:'CmdOrCtrl+2',click:()=>setSource('local')},{label:'Spotify',accelerator:'CmdOrCtrl+3',click:()=>setSource('spotify')},{label:'SoundCloud',accelerator:'CmdOrCtrl+7',click:()=>setSource('soundcloud')},{label:'Sesión',accelerator:'CmdOrCtrl+6',click:()=>setSource('session')},{type:'separator'},{label:'Análisis armónico',accelerator:'CmdOrCtrl+4',click:()=>setSource('harmonic')},{label:'Descargas',accelerator:'CmdOrCtrl+5',click:()=>setSource('downloads')},{type:'separator'},{label:'Enviar sugerencia…',accelerator:'CmdOrCtrl+Shift+U',click:()=>send('wave:suggest-request',source)}]},
    {label:'Edición',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{label:'Copiar',accelerator:'CmdOrCtrl+C',click:()=>send('wave:copy-request')},{label:'Pegar',accelerator:'CmdOrCtrl+V',click:()=>send('wave:paste-request')},{label:'Seleccionar todo',accelerator:'CmdOrCtrl+A',click:()=>send('wave:select-request')}]},{label:'Visualización',submenu:[{label:'Atrás',accelerator:'CmdOrCtrl+[',click:()=>send('wave:navigate-request',-1)},{label:'Adelante',accelerator:'CmdOrCtrl+]',click:()=>send('wave:navigate-request',1)},{type:'separator'},{label:'Actualizar biblioteca',accelerator:'CmdOrCtrl+R',click:()=>send('wave:refresh-request',null)},{role:'togglefullscreen'}]},{role:'windowMenu'}
  ]));await createWindow();startSync();astral.start();try{iphonePoller?.start();}catch{}bridge = startBridge({userData:app.getPath('userData'),getAgentWindow,destroyAgentWindow,ops:agentOps});app.on('activate',async()=>{if(!win||win.isDestroyed()){await createWindow();attachSyncWindow();pushSyncStatus();}});
}).catch(error=>{report('crash',error);dialog.showErrorBox('Wave',error.message);app.quit();});
app.on('before-quit',()=>{bridge?.close();});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
app.on('before-quit',()=>{reporter?.stop();relay?.stop();syncScheduler?.stop();clearInterval(syncTimer);harmonic?.cancel('analyze');harmonic?.cancel('download');});
