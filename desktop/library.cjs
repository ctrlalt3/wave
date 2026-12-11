const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.aiff', '.aif', '.webm']);
const STATE_FILE = '.wave-library.json';
function privateHost(host) {
  host = host.toLowerCase();
  if (host === 'localhost' || host === '[::1]' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/); if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
function serverURL(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Introduce una dirección HTTP o HTTPS sin credenciales.');
  if (url.protocol === 'http:' && !privateHost(url.hostname)) throw new Error('Usa https. Solo se permite http en este Mac o en tu red local.');
  url.hash = ''; url.search = ''; if (!url.pathname.endsWith('/')) url.pathname += '/'; return url.href;
}
function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}
function emptyState() { return {hidden: [], orders: {}}; }
async function readState(root) {
  try {
    const file = path.join(root, STATE_FILE); const info = await fs.lstat(file);
    if (info.isSymbolicLink() || info.size > 5 * 1024 * 1024) throw new Error('El archivo de organización de Wave no es válido.');
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    return {hidden: Array.isArray(value.hidden) ? value.hidden.filter(x => typeof x === 'string') : [], orders: value.orders && typeof value.orders === 'object' && !Array.isArray(value.orders) ? value.orders : {}};
  } catch (error) { if (error.code === 'ENOENT') return emptyState(); throw new Error('No se pudo leer la organización de esta biblioteca.'); }
}
async function writeState(root, state) {
  const temp = path.join(root, `.wave-state-${crypto.randomUUID()}.tmp`);
  try { await fs.writeFile(temp, JSON.stringify(state, null, 2), {flag: 'wx', mode: 0o600}); await fs.rename(temp, path.join(root, STATE_FILE)); }
  finally { await fs.rm(temp, {force: true}); }
}
function scanError(error, folder) {
  const name = path.basename(folder) || folder;
  if (error?.name === 'AbortError') return error;
  if (error?.code === 'EACCES' || error?.code === 'EPERM') return Object.assign(new Error(`macOS no permite a Wave leer «${name}». Ábrela en Ajustes del Sistema → Privacidad y seguridad → Archivos y carpetas (o Acceso total al disco) y activa Wave; después vuelve a elegir la carpeta.`), {code: 'permission', folder});
  if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return Object.assign(new Error(`La carpeta «${name}» ya no existe o el disco se ha desconectado. Conéctalo o elige otra carpeta.`), {code: 'missing', folder});
  if (error?.code === 'EIO' || error?.code === 'ENXIO') return Object.assign(new Error(`No se pudo leer «${name}»: el disco no responde. Comprueba la conexión del disco.`), {code: 'io', folder});
  return error;
}
function aborted() { const error = new Error('Lectura de la carpeta cancelada.'); error.name = 'AbortError'; return error; }
async function scanLibrary(folder, options = {}) {
  const {signal, onProgress} = options; let root;
  try { root = await fs.realpath(folder); } catch (error) { throw scanError(error, folder); }
  const tracks = []; const files = new Map(); const folders = []; let skipped = 0, lastProgress = 0;
  async function walk(dir, parent = null) {
    if (signal?.aborted) throw aborted();
    let entries;
    try { entries = await fs.readdir(dir, {withFileTypes: true}); } catch (error) { if (dir === root) throw scanError(error, folder); skipped++; return 0; }
    const relative = path.relative(root, dir).split(path.sep).join('/');
    const record = {path: relative, parent, name: path.basename(dir), count: 0, directCount: 0}; folders.push(record);
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { record.count += await walk(file, relative); continue; }
      if (!entry.isFile() || !AUDIO.has(path.extname(file).toLowerCase())) continue;
      let info; try { info = await fs.stat(file); } catch { skipped++; continue; }
      const relPath = path.relative(root, file).split(path.sep).join('/');
      const id = crypto.createHash('sha256').update(root + '\0' + relPath).digest('hex'); files.set(id, file);
      tracks.push({id, relPath, filename: entry.name, name: path.basename(file, path.extname(file)), folder: relative || path.basename(root), folderPath: relative, format: path.extname(file).slice(1).toUpperCase(), size: info.size, modified: info.mtimeMs, source: 'local', url: `wave-audio://library/${id}`});
      record.count++; record.directCount++;
      if (onProgress && tracks.length - lastProgress >= 250) { lastProgress = tracks.length; onProgress({found: tracks.length, folder: relative}); }
      if (signal?.aborted) throw aborted();
    }
    return record.count;
  }
  await walk(root);
  if (signal?.aborted) throw aborted();
  onProgress?.({found: tracks.length, done: true});
  tracks.sort((a,b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
  folders.sort((a,b) => a.path.localeCompare(b.path));
  return {root, tracks, folders, files, skipped, state: await readState(root)};
}

// ---------- Carga por carpetas (bajo demanda) ----------
// Solo se lee la carpeta que se abre; el resto se lee al navegar o al pedir «Todas las canciones».
const SYSTEM_ROOTS = new Set(['/', '/System', '/Library', '/Applications', '/Volumes', '/Users', '/private', '/usr', '/bin', '/sbin', '/opt', '/cores', '/dev']);
function isSystemRoot(folder) { return SYSTEM_ROOTS.has(path.resolve(folder)); }
function trackRecord(root, file, info) {
  const relPath = path.relative(root, file).split(path.sep).join('/'); const folderPath = path.posix.dirname(relPath) === '.' ? '' : path.posix.dirname(relPath);
  const id = crypto.createHash('sha256').update(root + '\0' + relPath).digest('hex');
  return {id, relPath, filename: path.basename(file), name: path.basename(file, path.extname(file)), folder: folderPath || path.basename(root), folderPath, format: path.extname(file).slice(1).toUpperCase(), size: info.size, modified: info.mtimeMs, source: 'local', url: `wave-audio://library/${id}`};
}
async function openLibrary(folder) {
  let root;
  try { root = await fs.realpath(folder); } catch (error) { throw scanError(error, folder); }
  if (isSystemRoot(root)) throw Object.assign(new Error(`«${root}» es una carpeta del sistema o el disco entero. Elige la carpeta donde guardas tu música, por ejemplo ~/Music.`), {code: 'system'});
  const info = await fs.stat(root).catch(error => { throw scanError(error, folder); });
  if (!info.isDirectory()) throw new Error('Elige una carpeta, no un archivo.');
  const library = {root, tracks: [], folders: [{path: '', parent: null, name: path.basename(root), count: null, directCount: 0}], files: new Map(), loadedFolders: new Set(), skipped: 0, lazy: true, state: await readState(root)};
  await loadFolder(library, '');
  return library;
}
function recount(library) {
  const byParent = new Map(); for (const f of library.folders) { if (f.parent === null) continue; if (!byParent.has(f.parent)) byParent.set(f.parent, []); byParent.get(f.parent).push(f); }
  const total = f => { if (!library.loadedFolders.has(f.path)) return null; let n = f.directCount; for (const child of byParent.get(f.path) || []) { const c = total(child); if (c === null) return f.count = null; n += c; } return n; };
  for (const f of library.folders) f.count = total(f);
}
async function loadFolder(library, relative, options = {}) {
  if (library.loadedFolders.has(relative)) return library;
  const record = library.folders.find(folder => folder.path === relative); if (!record) throw new Error('Carpeta no autorizada.');
  const dir = relative ? path.join(library.root, ...relative.split('/')) : library.root;
  const real = await fs.realpath(dir).catch(error => { throw scanError(error, dir); });
  if (real !== library.root && !inside(library.root, real)) throw new Error('Carpeta fuera de la biblioteca.');
  let entries; try { entries = await fs.readdir(real, {withFileTypes: true}); } catch (error) { if (!relative) throw scanError(error, dir); library.skipped++; entries = []; }
  entries.sort((a, b) => a.name.localeCompare(b.name, 'es', {numeric: true}));
  record.directCount = 0;
  for (const entry of entries) {
    if (options.signal?.aborted) throw aborted();
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const file = path.join(real, entry.name);
    if (entry.isDirectory()) { const childPath = relative ? `${relative}/${entry.name}` : entry.name; if (!library.folders.some(f => f.path === childPath)) library.folders.push({path: childPath, parent: relative, name: entry.name, count: null, directCount: 0}); continue; }
    if (!entry.isFile() || !AUDIO.has(path.extname(file).toLowerCase())) continue;
    let info; try { info = await fs.stat(file); } catch { library.skipped++; continue; }
    const track = trackRecord(library.root, file, info); library.files.set(track.id, file); library.tracks.push(track); record.directCount++;
  }
  library.loadedFolders.add(relative); recount(library);
  library.folders.sort((a, b) => a.path.localeCompare(b.path));
  return library;
}
async function loadAll(library, options = {}) {
  let pending; let found = library.tracks.length, last = 0;
  while ((pending = library.folders.filter(folder => !library.loadedFolders.has(folder.path))).length) {
    for (const folder of pending) {
      if (options.signal?.aborted) throw aborted();
      await loadFolder(library, folder.path, options);
      found = library.tracks.length; if (options.onProgress && found - last >= 250) { last = found; options.onProgress({found, folder: folder.path}); }
    }
  }
  options.onProgress?.({found: library.tracks.length, done: true});
  return library;
}

// ---------- Mover canciones y carpetas dentro de la biblioteca (nunca sobrescribe) ----------
async function uniqueTarget(dir, name) {
  const ext = path.extname(name), stem = ext && !name.startsWith('.') ? name.slice(0, -ext.length) : name;
  for (let n = 0; n < 1000; n++) {
    const candidate = path.join(dir, n ? `${stem} (${n})${ext}` : name);
    try { await fs.lstat(candidate); } catch (error) { if (error.code === 'ENOENT') return candidate; throw error; }
  }
  throw new Error('Demasiados archivos con el mismo nombre.');
}
async function moveEntries(library, entries, destination) {
  const dest = await resolveDirectory(library, destination);
  const results = [];
  for (const entry of Array.isArray(entries) ? entries.slice(0, 5000) : []) {
    try {
      let source;
      if (entry?.type === 'track') source = await resolveTrack(library, entry.id);
      else if (entry?.type === 'folder') { if (!entry.path) throw new Error('No se puede mover la carpeta raíz.'); source = await resolveDirectory(library, entry.path); }
      else throw new Error('Elemento no válido.');
      const name = path.basename(source);
      if (path.dirname(source) === dest) { results.push({...entry, name, status: 'same'}); continue; }
      if (entry.type === 'folder' && (dest === source || inside(source, dest))) throw new Error('No se puede mover una carpeta dentro de sí misma.');
      const target = await uniqueTarget(dest, name);
      await fs.rename(source, target);
      results.push({...entry, name, status: 'moved', to: path.relative(library.root, target).split(path.sep).join('/')});
    } catch (error) { results.push({...entry, status: 'error', error: error.message}); }
  }
  return results;
}
async function resolveTrack(library, id) {
  const file = library.files.get(id); if (!file) throw new Error('Archivo no autorizado.');
  const real = await fs.realpath(file);
  if (!inside(library.root, real) || !AUDIO.has(path.extname(real).toLowerCase())) throw new Error('Archivo fuera de la biblioteca.');
  if (!(await fs.stat(real)).isFile()) throw new Error('No es una canción.'); return real;
}
async function resolveDirectory(library, relative) {
  if (typeof relative !== 'string' || !library.folders.some(folder => folder.path === relative)) throw new Error('Carpeta no autorizada.');
  const real = await fs.realpath(path.join(library.root, relative));
  if ((real !== library.root && !inside(library.root, real)) || !(await fs.stat(real)).isDirectory()) throw new Error('Carpeta fuera de la biblioteca.'); return real;
}
async function editState(library, operation) {
  const state = await readState(library.root); const valid = new Set(library.tracks.map(track => track.relPath));
  if (operation.action === 'hidden') {
    if (!Array.isArray(operation.paths) || !operation.paths.length || operation.paths.some(p => !valid.has(p)) || typeof operation.hidden !== 'boolean') throw new Error('Selección no válida.');
    const hidden = new Set(state.hidden); for (const file of operation.paths) operation.hidden ? hidden.add(file) : hidden.delete(file); state.hidden = [...hidden];
  } else if (operation.action === 'order') {
    if (typeof operation.scope !== 'string' || !Array.isArray(operation.paths) || operation.paths.some(p => !valid.has(p)) || new Set(operation.paths).size !== operation.paths.length) throw new Error('Orden no válido.');
    if (operation.scope !== '*' && !library.folders.some(folder => folder.path === operation.scope)) throw new Error('Carpeta no válida.');
    state.orders = {...state.orders, [operation.scope]: operation.paths};
  } else throw new Error('Operación no válida.');
  await writeState(library.root, state); library.state = state; return state;
}
async function copyInto(entries, destination) {
  const dest = await fs.realpath(destination); if (!(await fs.stat(dest)).isDirectory()) throw new Error('El destino no es una carpeta.');
  const results = [];
  for (const entry of entries) {
    let temp;
    try {
      const source = await fs.realpath(entry.file);
      if (!inside(entry.root, source) || !AUDIO.has(path.extname(source).toLowerCase())) throw new Error('La canción ya no está en su biblioteca.');
      const name = path.basename(entry.file); const target = path.join(dest, name);
      let existed = false;
      try { const info = await fs.lstat(target); existed = true; if (info.isDirectory()) throw new Error('El destino contiene una carpeta con ese nombre.'); if (await fs.realpath(target) === source) { results.push({id: entry.id, name, status: 'same'}); continue; } } catch (error) { if (error.code !== 'ENOENT') throw error; }
      temp = path.join(dest, `.wave-copy-${crypto.randomUUID()}.tmp`);
      await fs.copyFile(source, temp, require('node:fs').constants.COPYFILE_EXCL);
      await fs.rename(temp, target); temp = null;
      results.push({id: entry.id, name, status: existed ? 'overwritten' : 'copied'});
    } catch (error) { results.push({id: entry.id, name: entry.name, status: 'error', error: error.message}); }
    finally { if (temp) await fs.rm(temp, {force: true}); }
  }
  return {destination: dest, results};
}
// 16 MB is the largest a FLAC PICTURE block can be.
async function embeddedCover(file) {
  try {
    const {parseFile} = await import('music-metadata');
    const picture = (await parseFile(file, {skipCovers: false, skipPostHeaders: true})).common.picture?.[0];
    if (picture && picture.data.length <= 16 * 1024 * 1024 && ['image/jpeg', 'image/png', 'image/webp'].includes(picture.format)) return `data:${picture.format};base64,${Buffer.from(picture.data).toString('base64')}`;
  } catch {}
  return '';
}

module.exports = {embeddedCover, moveEntries, openLibrary, loadFolder, loadAll, isSystemRoot, scanError, serverURL, inside, scanLibrary, resolveTrack, resolveDirectory, editState, copyInto, readState};
