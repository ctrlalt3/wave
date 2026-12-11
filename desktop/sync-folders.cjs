// Carpetas sincronizadas (2.4) y vista previa de borrados (2.5). La lógica de selección y de plan
// es pura; el disco (escaneo local, índice) y las acciones se inyectan o usan fs de Node.
const nodeFs = require('node:fs/promises');
const nodeCrypto = require('node:crypto');
const path = require('node:path');
const {planSync, destructive} = require('./sync-plan.cjs');

const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.aiff', '.aif', '.webm']);
const entries = value => value instanceof Map ? value : new Map(Object.entries(value || {}));
const clean = folders => [...new Set((Array.isArray(folders) ? folders : []).filter(f => typeof f === 'string').map(f => f.split('/').filter(Boolean).join('/')).filter(f => f && !f.split('/').includes('..')))].sort();

// Una ruta está dentro si es la carpeta elegida o cuelga de ella. Sin selección no se sincroniza nada.
const inFolders = (relPath, folders) => folders.some(f => relPath === f || relPath.startsWith(f + '/'));

// Un id entra solo si TODAS sus rutas conocidas (servidor, base, local) están dentro: así un archivo
// movido hacia fuera de la selección no se convierte en un borrado.
function scopeStates({server, base, local}, folders) {
  folders = clean(folders);
  const states = [entries(server), entries(base), entries(local)];
  const out = states.map(() => new Map());
  for (const id of new Set(states.flatMap(s => [...s.keys()]))) {
    if (!states.every(s => !s.has(id) || inFolders(s.get(id).path, folders))) continue;
    states.forEach((s, i) => { if (s.has(id)) out[i].set(id, s.get(id)); });
  }
  return {server: out[0], base: out[1], local: out[2]};
}

function scopedPlan(states, folders) { const s = scopeStates(states, folders); return {plan: planSync(s), ...s}; }

const stable = value => JSON.stringify(value, (_k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
const planId = plan => nodeCrypto.createHash('sha256').update(stable(destructive(plan))).digest('hex');

// Lo que se enseña antes de borrar: conteo y espacio por lado, más la lista de archivos.
function preview(plan, {server, local}) {
  const sizeOf = (map, id) => Number(entries(map).get(id)?.size) || 0;
  const side = (items, map) => ({count: items.length, bytes: items.reduce((sum, i) => sum + sizeOf(map, i.id), 0), items: items.map(i => ({id: i.id, path: i.path, size: sizeOf(map, i.id)}))});
  return {planId: planId(plan), local: side(plan.deleteLocal, local), remote: side(plan.deleteRemote, server), keptModified: plan.keepModified.length, conflicts: plan.conflicts.length};
}

// Ejecuta exactamente el plan mostrado: si no coincide con el id confirmado, no hace nada.
async function runPlan(plan, confirmedId, {deleteLocal, deleteRemote}) {
  if (!confirmedId || planId(plan) !== confirmedId) throw new Error('El plan cambió. Vuelve a revisar los borrados.');
  const done = {local: [], remote: [], failed: []};
  for (const item of plan.deleteLocal) { try { await deleteLocal(item); done.local.push(item.id); } catch (error) { done.failed.push({id: item.id, error: error.message}); } }
  for (const item of plan.deleteRemote) { try { await deleteRemote(item); done.remote.push(item.id); } catch (error) { done.failed.push({id: item.id, error: error.message}); } }
  return done;
}

// Estado local de las carpetas elegidas: {id -> {path, hash, size}}. El id es el hash (identidad por
// contenido, D2). Se cachea por (size, mtimeMs) para no releer lo que no cambió.
async function scanLocal(root, folders, cache = {}, {fs = nodeFs} = {}) {
  const found = new Map(), seen = {};
  const hashFile = file => new Promise((resolve, reject) => { const h = nodeCrypto.createHash('sha256'); require('node:fs').createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex'))); });
  async function walk(dir, rel) {
    let items; try { items = await fs.readdir(dir, {withFileTypes: true}); } catch { return; }
    for (const item of items) {
      if (item.name.startsWith('.')) continue;
      const relPath = rel ? rel + '/' + item.name : item.name, file = path.join(dir, item.name);
      if (item.isDirectory()) { await walk(file, relPath); continue; }
      if (!item.isFile() || !AUDIO.has(path.extname(item.name).toLowerCase())) continue;
      const info = await fs.stat(file); const hit = cache[relPath];
      const hash = hit && hit.size === info.size && hit.mtimeMs === info.mtimeMs ? hit.hash : await hashFile(file);
      seen[relPath] = {size: info.size, mtimeMs: info.mtimeMs, hash};
      found.set(hash, {path: relPath, hash, size: info.size});
    }
  }
  for (const folder of clean(folders)) await walk(path.join(root, ...folder.split('/')), folder);
  return {local: found, cache: seen};
}

// Índice persistente: carpetas elegidas, estado del servidor (de los cambios), base de la última
// sincronización y caché de hashes. Escritura atómica.
class SyncIndex {
  constructor({dir, fs = nodeFs}) { this.dir = dir; this.fs = fs; this.file = path.join(dir, 'sync-index.json'); this.data = {folders: [], server: {}, base: {}, hashes: {}, entities: {}, sessions: []}; this.chain = Promise.resolve(); }
  async load() { try { this.data = {...this.data, ...JSON.parse(await this.fs.readFile(this.file, 'utf8'))}; } catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; } return this; }
  // Atómica y serializada: el ciclo en segundo plano y los botones de Ajustes guardan a la vez.
  save() {
    const write = async () => { await this.fs.mkdir(this.dir, {recursive: true}); const t = this.file + '.tmp'; await this.fs.writeFile(t, JSON.stringify(this.data)); await this.fs.rename(t, this.file); };
    const next = this.chain.then(write, write); this.chain = next.catch(() => {}); return next;
  }
  get folders() { return this.data.folders; }
  async setFolders(folders) { this.data.folders = clean(folders); await this.save(); return this.data.folders; }
  // apply para SyncEngine: mantiene el estado del servidor a partir de /api/sync/changes.
  apply = async (changes, {resync} = {}) => {
    if (resync) { this.data.server = {}; this.data.entities = {}; }
    for (const c of changes) {
      if (c.entity !== 'track') { // like, hidden, folder, order, playlist, playlist_item: se guardan tal cual (`entity` -> `id` -> `data`)
        if (typeof c.entity !== 'string' || typeof c.id !== 'string') continue;
        const bucket = this.data.entities[c.entity] ||= {};
        if (c.op === 'delete') delete bucket[c.id]; else bucket[c.id] = c.data ?? true;
        continue;
      }
      if (c.op === 'delete') delete this.data.server[c.id];
      else if (c.data?.path) this.data.server[c.id] = {path: c.data.path, hash: c.data.sha256, size: c.data.size, aliases: c.data.aliases || [c.data.path]};
    }
    await this.save();
  };
  // Tras subir/bajar: lo transferido pasa a la base; las subidas convertidas se anotan (hash origen -> hash subido)
  // para no reconvertirlas ni bajar de vuelta su versión convertida.
  async markTransferred(done, {server, local}) {
    for (const item of [...done.downloaded, ...done.uploaded]) { const s = entries(server).get(item.id) || entries(local).get(item.id); this.data.base[item.id] = {path: item.path, hash: item.hash, size: s?.size ?? 0}; }
    if (done.converted.length) { this.data.sources ||= {}; for (const c of done.converted) this.data.sources[c.sourceHash] = c.id; }
    await this.save();
  }
  // Tras ejecutar: lo borrado sale de la base y lo que coincide en ambos lados pasa a ser la nueva base.
  async commit({server, local}, done) {
    for (const id of [...done.local, ...done.remote]) delete this.data.base[id];
    for (const [id, s] of entries(server)) { const l = entries(local).get(id); if (l && l.hash === s.hash && l.path === s.path && !done.local.includes(id)) this.data.base[id] = {path: s.path, hash: s.hash, size: s.size}; }
    await this.save();
  }
}

module.exports = {clean, inFolders, scopeStates, scopedPlan, planId, preview, runPlan, scanLocal, SyncIndex};
