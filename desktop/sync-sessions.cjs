// Carpetas de sesión: carpetas del Mac (en cualquier disco) que se mantienen iguales en `sesion/<nombre>/`
// del servidor. Se comparan por ruta (no por contenido, como las carpetas de la biblioteca) para que dos copias
// de una canción en subcarpetas distintas sigan siendo dos. Nunca sobrescribe ni borra: los borrados solo
// salen de aquí como lista para confirmar. Subir es automático; bajar, solo lo que se haya elegido
// (`session.wanted`: clave -> true).
const nodeFs = require('node:fs/promises');
const nodeCrypto = require('node:crypto');
const path = require('node:path');
const {planSync} = require('./sync-plan.cjs');
const {uploadFile, downloadBlob, hashFile} = require('./sync-transfer.cjs');

const PREFIX = 'sesion';
// Archivo oculto con el id de la carpeta. Si no está, el disco no está (o es otra carpeta): se pausa.
const MARKER = '.wave-session';
const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.aiff', '.aif', '.webm']);
const nfc = value => value.normalize('NFC');
const keyOf = rel => nfc(rel).toLowerCase(); // el disco del Mac no distingue mayúsculas
const remote = (session, rel) => `${PREFIX}/${session.name}/${rel}`;

class Unavailable extends Error { constructor() { super('La carpeta no está accesible. ¿Está conectado el disco?'); this.code = 'unavailable'; } }

async function readMarker(dir, fs) { try { return (await fs.readFile(path.join(dir, MARKER), 'utf8')).trim(); } catch { return null; } }
async function isAvailable(session, {fs = nodeFs} = {}) { return await readMarker(session.path, fs) === session.id; }
async function exists(file, fs) { try { await fs.lstat(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }

const within = (parent, child) => { const r = path.relative(parent, child); return r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };

async function addSession(sessions, folder, {fs = nodeFs, uuid = nodeCrypto.randomUUID} = {}) {
  const dir = await fs.realpath(folder);
  if (!(await fs.stat(dir)).isDirectory()) throw new Error('Elige una carpeta.');
  const clash = sessions.find(s => within(s.path, dir) || within(dir, s.path));
  if (clash?.path === dir) return clash;
  if (clash) throw new Error(`«${path.basename(dir)}» está dentro de «${clash.name}» o la contiene. Elige otra carpeta.`);
  const wanted = nfc(path.basename(dir)).replace(/\\/g, '-').replace(/^\.+/, '') || 'Sesión';
  let name = wanted; for (let n = 2; sessions.some(s => keyOf(s.name) === keyOf(name)); n++) name = `${wanted} ${n}`;
  let id = await readMarker(dir, fs);
  if (!id || sessions.some(s => s.id === id)) { id = uuid(); await fs.writeFile(path.join(dir, MARKER), id); }
  const session = {id, name, path: dir, base: {}, hashes: {}, deleting: {}};
  sessions.push(session); return session;
}

// Lee la carpeta entera. Cualquier fallo de lectura la da por no disponible: una lectura a medias
// parecería un montón de borrados. `busy` son archivos recién tocados (copia en curso): se dejan para luego.
// Canciones y subcarpetas que hay en el disco, sin leer su contenido.
async function walkFolder(root, fs) {
  const files = [], folders = [];
  async function walk(dir, rel) {
    for (const item of await fs.readdir(dir, {withFileTypes: true})) {
      if (item.name.startsWith('.')) continue;
      const relPath = rel ? `${rel}/${nfc(item.name)}` : nfc(item.name), file = path.join(dir, item.name);
      if (item.isDirectory()) { folders.push(relPath); await walk(file, relPath); continue; }
      if (!item.isFile() || !AUDIO.has(path.extname(item.name).toLowerCase())) continue;
      files.push({path: relPath, file, info: await fs.stat(file)});
    }
  }
  await walk(root, '');
  return {files, folders};
}

async function listLocal(session, {fs = nodeFs} = {}) {
  if (!await isAvailable(session, {fs})) throw new Unavailable();
  try {
    const {files, folders} = await walkFolder(session.path, fs);
    return {folders, files: files.map(f => ({path: f.path, size: f.info.size}))};
  } catch { throw new Unavailable(); }
}

async function scanSession(session, {fs = nodeFs, settle = 5000, onProgress = () => {}} = {}) {
  if (!await isAvailable(session, {fs})) throw new Unavailable();
  const files = new Map(), busy = new Set(), cache = {};
  try {
    const found = (await walkFolder(session.path, fs)).files;
    for (const [n, {path: relPath, file, info}] of found.entries()) {
      const hit = session.hashes[relPath];
      if (settle && Math.abs(Date.now() - info.mtimeMs) < settle) { busy.add(keyOf(relPath)); continue; }
      let hash = hit && hit.size === info.size && hit.mtimeMs === info.mtimeMs ? hit.hash : null;
      if (!hash) { onProgress({phase: 'scan', done: n + 1, total: found.length, name: relPath}); hash = await hashFile(file); }
      cache[relPath] = {size: info.size, mtimeMs: info.mtimeMs, hash};
      files.set(keyOf(relPath), {path: relPath, hash, size: info.size, file});
    }
  } catch { throw new Unavailable(); }
  if (!await isAvailable(session, {fs})) throw new Unavailable();
  session.hashes = cache;
  return {files, busy};
}

// Archivos del servidor bajo `sesion/<nombre>/`, mirando todas las rutas de cada canción. `clashes`: nombres
// que solo se diferencian en mayúsculas y no caben juntos en el Mac.
function serverFiles(tracks, session) {
  const prefix = remote(session, ''), all = [], files = new Map(), clashes = [];
  for (const track of Object.values(tracks)) for (const full of track.aliases?.length ? track.aliases : [track.path]) {
    if (typeof full !== 'string' || !nfc(full).startsWith(prefix)) continue;
    const rel = nfc(full).slice(prefix.length);
    if (rel.includes('\\') || rel.split('/').some(part => !part || part.startsWith('.'))) continue;
    all.push({path: rel, hash: track.hash, size: track.size});
  }
  for (const item of all.sort((a, b) => a.path < b.path ? -1 : 1)) {
    const had = files.get(keyOf(item.path));
    if (!had) files.set(keyOf(item.path), item);
    else if (had.hash !== item.hash) clashes.push(item);
  }
  return {files, clashes};
}

async function compare(session, tracks, options) {
  const {files: local, busy} = await scanSession(session, options);
  const {files: server, clashes} = serverFiles(tracks, session);
  const skip = new Set(busy);
  // Borrados ya confirmados que el servidor aún no ha aplicado: ni se bajan otra vez ni se vuelven a preguntar.
  for (const [key, hash] of Object.entries(session.deleting)) {
    if (!local.has(key) && server.get(key)?.hash === hash) skip.add(key); else delete session.deleting[key];
  }
  for (const [key, item] of server) { const l = local.get(key); if (l && l.hash === item.hash) session.base[key] = {path: l.path, hash: l.hash}; }
  for (const key of Object.keys(session.base)) if (!server.has(key) && !local.has(key) && !skip.has(key)) delete session.base[key];
  const view = map => new Map([...map].filter(([key]) => !skip.has(key)));
  const plan = planSync({server: view(server), base: view(new Map(Object.entries(session.base))), local: view(local)});
  return {plan, server, local, busy, clashes};
}

// Lo que se enseña antes de borrar. `local`: se quitaría del Mac; `remote`: se quitaría del servidor.
function deletions(session, {plan, server, local}) {
  const item = (entry, map) => ({id: `${session.id}:${entry.id}`, key: entry.id, session: session.id, path: remote(session, entry.path), hash: entry.hash, size: map.get(entry.id)?.size || 0});
  return {deleteLocal: plan.deleteLocal.map(e => item(e, local)), deleteRemote: plan.deleteRemote.map(e => item(e, server))};
}

// Ruta real en disco de `rel`, reutilizando carpetas que ya existan con otra normalización o mayúsculas.
async function diskPath(root, rel, fs = nodeFs) {
  let current = root;
  for (const part of rel.split('/')) {
    if (!part || part === '.' || part === '..') throw new Error('Ruta no válida.');
    let names = []; try { names = await fs.readdir(current); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    current = path.join(current, names.find(n => n === part) ?? names.find(n => keyOf(n) === keyOf(part)) ?? part);
    try { if ((await fs.lstat(current)).isSymbolicLink()) throw new Error('Ruta no válida.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return current;
}

function freeName(rel, label, taken) {
  const ext = path.posix.extname(rel), stem = rel.slice(0, rel.length - ext.length);
  for (let n = 1; ; n++) {
    const candidate = `${stem} (${label}${n > 1 ? ' ' + n : ''})${ext}`;
    if (!taken.has(keyOf(candidate))) { taken.add(keyOf(candidate)); return candidate; }
  }
}

// Sube lo que falte y baja lo elegido. `tracks` es el índice del servidor (hash -> {hash, size, path, aliases}) y se
// actualiza con lo subido o movido. `moveRemote(hash, from, to)` renombra en el servidor.
async function syncSession(session, {tracks, request, moveRemote, fs = nodeFs, settle, onProgress = () => {}}) {
  const state = await compare(session, tracks, {fs, settle, onProgress});
  const wanted = session.wanted ||= {};
  for (const [key, item] of state.server) if (state.local.get(key)?.hash === item.hash) delete wanted[key];
  const {plan, server, local, clashes} = state;
  const done = {uploaded: [], downloaded: [], failed: [], ...deletions(session, state)};
  const taken = new Set([...server.keys(), ...local.keys(), ...state.busy]);
  const addRemote = (hash, full, size) => { const t = tracks[hash] ||= {hash, size, path: full, aliases: []}; if (!t.aliases?.includes(full)) t.aliases = [...(t.aliases || [t.path]), full]; };
  const move = async (item, to) => {
    await moveRemote(item.hash, remote(session, item.path), remote(session, to));
    const t = tracks[item.hash]; if (!t) return;
    t.aliases = (t.aliases?.length ? t.aliases : [t.path]).map(p => nfc(p) === remote(session, item.path) ? remote(session, to) : p); t.path = t.aliases[0];
  };
  const attempt = async (rel, work) => {
    if (!await isAvailable(session, {fs})) throw new Unavailable();
    try { await work(); } catch (error) { done.failed.push({path: remote(session, rel), error: error.message}); }
  };
  const uploads = [], downloads = [];

  for (const item of clashes) await attempt(item.path, () => move(item, freeName(item.path, '2', taken)));
  for (const e of plan.download) if (!e.replace && wanted[e.id]) downloads.push(server.get(e.id));
  for (const e of plan.upload) {
    if (!e.replace) { uploads.push(local.get(e.id)); continue; }
    // Cambió solo en el Mac: la versión anterior se renombra en el servidor y la nueva se queda con el nombre.
    const old = server.get(e.id);
    await attempt(old.path, async () => { await move(old, freeName(old.path, 'anterior', taken)); delete session.base[e.id]; uploads.push(local.get(e.id)); });
  }
  // Borrado en el servidor pero cambiado después en el Mac: es música nueva, se vuelve a subir.
  for (const e of plan.keepModified) if (e.reason === 'deleted-on-server') { delete session.base[e.id]; uploads.push(local.get(e.id)); }
  // Mismo nombre, contenido distinto: el del Mac cambia de nombre y se conservan los dos. Si el cambio vino
  // solo del servidor, el Mac no se toca hasta que se elija bajarlo.
  for (const key of [...plan.download.filter(e => e.replace && wanted[e.id]), ...plan.conflicts].map(e => e.id)) {
    const mine = local.get(key), theirs = server.get(key);
    if (!mine || !theirs || mine.hash === theirs.hash) continue;
    await attempt(mine.path, async () => {
      const renamed = freeName(mine.path, 'Mac', taken), file = path.join(path.dirname(mine.file), path.posix.basename(renamed));
      if (await exists(file, fs)) throw new Error('Ya existe un archivo con ese nombre.');
      await fs.rename(mine.file, file); delete session.base[key];
      uploads.push({...mine, path: renamed, file}); if (wanted[key]) downloads.push(theirs);
    });
  }

  for (const [n, item] of uploads.entries()) await attempt(item.path, async () => {
    onProgress({phase: 'upload', done: n + 1, total: uploads.length, name: item.path});
    const result = await uploadFile({request, file: item.file, sha256: item.hash, size: item.size, path: remote(session, item.path), fs});
    const stored = nfc(result.path || remote(session, item.path));
    addRemote(item.hash, stored, item.size);
    let rel = item.path;
    const given = stored.slice(remote(session, '').length);
    if (keyOf(given) !== keyOf(rel)) { // el servidor ya tenía otro archivo con ese nombre y puso el sufijo
      const file = path.join(path.dirname(item.file), path.posix.basename(given));
      if (await exists(file, fs)) throw new Error('Ya existe un archivo con ese nombre.');
      await fs.rename(item.file, file); delete session.base[keyOf(rel)]; rel = given;
    }
    session.base[keyOf(rel)] = {path: rel, hash: item.hash}; done.uploaded.push(remote(session, rel));
  });

  for (const [n, item] of downloads.entries()) await attempt(item.path, async () => {
    onProgress({phase: 'download', done: n + 1, total: downloads.length, name: item.path});
    const dest = await diskPath(session.path, item.path, fs);
    if (await exists(dest, fs)) return; // apareció mientras tanto: el próximo ciclo lo compara
    const temp = path.join(path.dirname(dest), `.wave-${item.hash.slice(0, 16)}`);
    await downloadBlob({request, sha256: item.hash, dest: temp, size: item.size, fs});
    if (await exists(dest, fs)) { await fs.rm(temp, {force: true}); return; }
    await fs.rename(temp, dest);
    delete wanted[keyOf(item.path)];
    session.base[keyOf(item.path)] = {path: item.path, hash: item.hash}; done.downloaded.push(remote(session, item.path));
  });
  return done;
}

// Marca para bajar las rutas elegidas (`sesion/<carpeta>/…`). Devuelve cuántas se pueden bajar.
function choose(sessions, paths) {
  let count = 0;
  for (const full of paths) {
    const session = sessions.find(s => nfc(String(full)).startsWith(remote(s, '')));
    if (!session) continue;
    (session.wanted ||= {})[keyOf(nfc(full).slice(remote(session, '').length))] = true; count++;
  }
  return count;
}

// Añade a cada archivo del servidor su situación en este Mac. `local`: id de carpeta -> Set de claves
// presentes en disco (sin entrada si el disco no está).
function annotate(files, sessions, local) {
  return files.map(file => {
    const full = nfc(String(file.path)), session = sessions.find(s => full.startsWith(remote(s, '')));
    if (!session) return {...file, status: 'unlinked'};
    const present = local.get(session.id);
    if (!present) return {...file, status: 'paused'};
    const rel = full.slice(remote(session, '').length), key = keyOf(rel), base = session.base[key];
    const wanted = session.wanted?.[key];
    if (present.has(key)) {
      const mine = Object.entries(session.hashes).find(([p]) => keyOf(p) === key)?.[1].hash;
      // Distinto del de la última sincronización en el servidor y sin cambios aquí: hay versión nueva.
      return {...file, status: base && mine === base.hash && file.sha256 !== base.hash ? (wanted ? 'queued' : 'changed') : 'here'};
    }
    if (session.deleting[key] || base?.hash === file.sha256) return {...file, status: 'deleted'};
    return {...file, status: wanted ? 'queued' : 'new'};
  });
}

// Copia canciones a una subcarpeta de sesión. Nunca sobrescribe: si el nombre está ocupado por otra, añade número.
async function addSongs(session, folder, sources, {fs = nodeFs} = {}) {
  if (!await isAvailable(session, {fs})) throw new Unavailable();
  const dir = folder ? await diskPath(session.path, folder, fs) : session.path;
  await fs.mkdir(dir, {recursive: true});
  const done = {added: [], skipped: [], failed: []};
  for (const source of sources) {
    const name = nfc(path.basename(source)), ext = path.extname(name), temp = path.join(dir, `.wave-copy-${nodeCrypto.randomUUID()}`);
    try {
      if (name.startsWith('.') || !AUDIO.has(ext.toLowerCase())) throw new Error('No es un archivo de audio compatible.');
      let target = path.join(dir, name), same = false;
      for (let n = 2; await exists(target, fs); n++) {
        if (await hashFile(target) === await hashFile(source)) { same = true; break; }
        target = path.join(dir, `${name.slice(0, -ext.length)} ${n}${ext}`);
      }
      if (same) { done.skipped.push(name); continue; }
      await fs.copyFile(source, temp); await fs.rename(temp, target); done.added.push(path.basename(target));
    } catch (error) { await fs.rm(temp, {force: true}).catch(() => {}); done.failed.push({name, error: error.message}); }
  }
  return done;
}

const relOf = (session, item) => item.path.slice(remote(session, '').length);

// Borrados ya confirmados. Ambos vuelven a comprobar el disco justo antes de actuar.
async function deleteFromMac(session, item, trash, {fs = nodeFs} = {}) {
  if (!await isAvailable(session, {fs})) throw new Unavailable();
  const file = await diskPath(session.path, relOf(session, item), fs);
  if (await hashFile(file) !== item.hash) throw new Error('Cambió en tu Mac; no se borra.');
  await trash(file); delete session.base[item.key];
}
async function deleteFromServer(session, item, enqueue, {fs = nodeFs} = {}) {
  if (!await isAvailable(session, {fs})) throw new Unavailable();
  if (await exists(await diskPath(session.path, relOf(session, item), fs), fs)) throw new Error('Ha vuelto a tu Mac; no se borra.');
  // Solo esta ruta: la misma canción puede estar en otra carpeta.
  await enqueue({type: 'track.path.delete', entity_id: item.hash, payload: {path: item.path}});
  session.deleting[item.key] = item.hash; delete session.base[item.key];
}

module.exports = {PREFIX, MARKER, Unavailable, addSession, isAvailable, listLocal, diskPath, choose, annotate, addSongs, walkFolder, scanSession, serverFiles, compare, deletions, syncSession, deleteFromMac, deleteFromServer};
