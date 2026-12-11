// Motor de sincronización con el servidor (D7/D8/D15): cola de operaciones durable en disco y
// ciclo pull -> aplicar -> push. Todo lo externo (fetch, fs, reloj, uuid) se inyecta.
const nodeFs = require('node:fs/promises');
const nodeCrypto = require('node:crypto');
const path = require('node:path');

class SyncError extends Error { constructor(message, {code, status, retryable = true} = {}) { super(message); this.code = code; this.status = status; this.retryable = retryable; } }
const BATCH = 100, MAX_PAGES = 5000;

class SyncEngine {
  // request(relativeUrl, options) -> Response (p. ej. ServerLibrary.authFetch). apply(changes, {resync}) -> Promise.
  constructor({dir, request, apply, deviceId, fs = nodeFs, now = Date.now, uuid = nodeCrypto.randomUUID, onResults = () => {}, pageLimit = 500, batch = BATCH}) {
    Object.assign(this, {dir, request, applyChanges: apply, deviceId, fs, now, uuid, onResults, pageLimit, batch});
    this.file = path.join(dir, 'sync-state.json');
    this.state = {cursor: 0, clientSeq: 0, queue: [], dead: [], lastSync: null, conflicts: 0};
    this.chain = Promise.resolve(); this.running = null;
  }
  async load() {
    try { this.state = {...this.state, ...JSON.parse(await this.fs.readFile(this.file, 'utf8'))}; }
    catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
    return this;
  }
  // Escritura atómica (tmp + rename), serializada para que nunca se crucen dos guardados.
  save() {
    const run = async () => {
      await this.fs.mkdir(this.dir, {recursive: true});
      const temp = this.file + '.tmp'; await this.fs.writeFile(temp, JSON.stringify(this.state)); await this.fs.rename(temp, this.file);
    };
    const next = this.chain.then(run, run); this.chain = next.catch(() => {}); return next;
  }
  async enqueue({type, entity_id, base_ver = null, payload = {}}) {
    const op = {op_id: this.uuid(), client_seq: ++this.state.clientSeq, type, entity_id, base_ver, payload, ts: this.now()};
    this.state.queue.push(op); await this.save(); return op;
  }
  status() { return {pending: this.state.queue.length, dead: this.state.dead.length, conflicts: this.state.conflicts, cursor: this.state.cursor, lastSync: this.state.lastSync}; }

  async call(url, options) {
    let response;
    try { response = await this.request(url, options); } catch (error) { throw new SyncError(error.message || 'Sin conexión', {code: 'network'}); }
    if (response.status === 401 || response.status === 403) throw new SyncError('El servidor no acepta este dispositivo.', {code: 'auth', status: response.status, retryable: false});
    return response;
  }
  async pull() {
    let resync = false, total = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const response = await this.call(`api/sync/changes?since=${this.state.cursor}&limit=${this.pageLimit}`, {method: 'GET'});
      if (response.status === 410) {
        if (this.state.cursor === 0) throw new SyncError('El servidor pide resincronizar desde el principio.', {code: 'server', status: 410}); // cursor anterior al tombstone más antiguo: carga completa paginada
        this.state.cursor = 0; resync = true; await this.save(); continue;
      }
      if (!response.ok) throw new SyncError(`El servidor respondió ${response.status}`, {code: 'server', status: response.status});
      const data = await response.json(); const changes = Array.isArray(data.changes) ? data.changes : [];
      if (changes.length) await this.applyChanges(changes, {resync}); // si falla, el cursor no avanza
      resync = false; total += changes.length;
      if (Number.isFinite(data.next)) this.state.cursor = data.next;
      await this.save();
      if (!data.has_more) return total;
    }
    throw new SyncError('Demasiadas páginas de cambios.', {code: 'server'});
  }
  async push() {
    let sent = 0;
    while (this.state.queue.length) {
      const ops = this.state.queue.slice(0, this.batch);
      const response = await this.call('api/sync/push', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({device_id: this.deviceId, ops})});
      if (response.status === 400 || response.status === 413 || response.status === 422) { // lote rechazado: aislar la operación defectuosa
        if (ops.length > 1) { this.batch = Math.max(1, Math.floor(ops.length / 2)); continue; }
        this.state.dead.push({...ops[0], error: response.status}); this.state.queue.shift(); await this.save(); continue;
      }
      if (!response.ok) throw new SyncError(`El servidor respondió ${response.status}`, {code: 'server', status: response.status});
      const data = await response.json(); const results = Array.isArray(data.results) ? data.results : [];
      const done = new Set(results.filter(r => ['applied', 'merged', 'conflict'].includes(r.status)).map(r => r.op_id));
      if (!done.size) throw new SyncError('Respuesta de push sin resultados.', {code: 'server'});
      // Contrato de push: `conflict` + error `invalid_op` = el servidor no entiende la operación (no se reintenta:
      // pasa a `dead`); cualquier otro `conflict` ya se resolvió en el servidor y llega por el próximo pull.
      const invalid = new Set(results.filter(r => r.status === 'conflict' && r.error === 'invalid_op').map(r => r.op_id));
      for (const op of ops) if (invalid.has(op.op_id)) this.state.dead.push({...op, error: 'invalid_op'});
      this.state.conflicts += results.filter(r => r.status === 'conflict' && r.error !== 'invalid_op').length;
      this.state.queue = this.state.queue.filter(op => !done.has(op.op_id)); await this.save(); // solo se descarta lo confirmado
      sent += done.size; await this.onResults(results, ops);
    }
    return sent;
  }
  // pull -> aplicar -> push. Una sola ejecución a la vez; las llamadas concurrentes comparten la misma.
  cycle() {
    if (this.running) return this.running;
    this.running = (async () => {
      try { const pulled = await this.pull(); const pushed = await this.push(); this.state.lastSync = this.now(); await this.save(); return {pulled, pushed}; }
      finally { this.running = null; }
    })();
    return this.running;
  }
}
module.exports = {SyncEngine, SyncError};
