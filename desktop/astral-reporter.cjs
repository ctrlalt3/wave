// Reporter de errores hacia Astral (127.0.0.1:47821). Sin ASTRAL_TOKEN queda inactivo: no captura ni envía.
// Cola JSON en userData, acotada por ítems, bytes y TTL. Todo se redacta antes de encolar.
// Rutas y cabecera según el diseño (D15/D16); el contrato ingest-contract.md no se pudo cotejar.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const BASE = 'http://127.0.0.1:47821';
const MAX_ITEMS = 100, MAX_BYTES = 1024 * 1024, TTL = 7 * 24 * 3600 * 1000, RETRY = 60 * 1000;
const FIELDS = ['title', 'message', 'stack', 'extra'];

// El redact() de mcp/logs.cjs no va empaquetado (necesita zod): sin él se usa una versión mínima.
let baseRedact;
try { baseRedact = require('./mcp/logs.cjs').redact; } catch {
  baseRedact = text => String(text)
    .replace(/\b(bearer\s+)[\w.~+/=-]{8,}/gi, '$1[oculto]')
    .replace(/((?:authorization|x-relay-token)\s*[:=]\s*)[^\r\n]+/gi, '$1[oculto]')
    .replace(/((?:token|secret|password|api[-_]?key)\w*\\?["']?\s*[:=]\s*(?:\\?["'])?)[^\s"'\\&,;}]+/gi, '$1[oculto]');
}

class AstralReporter {
  constructor({dir, fetch = globalThis.fetch, token = () => process.env.ASTRAL_TOKEN, secrets = () => [process.env.ASTRAL_TOKEN, process.env.RELAY_TOKEN], home = os.homedir(), now = Date.now, retry = RETRY, base = BASE}) {
    Object.assign(this, {base, file: path.join(dir, 'astral-queue.json'), fetch, token, secrets, home, now, retry});
    this.timer = null; this.busy = Promise.resolve();
  }
  get enabled() { return Boolean(this.token()); }
  redact(value) {
    let text = baseRedact(typeof value === 'string' ? value : JSON.stringify(value) ?? '');
    for (const secret of this.secrets()) if (secret) text = text.split(secret).join('[oculto]');
    return this.home && this.home !== '/' ? text.split(this.home).join('~') : text;
  }
  async read() {
    try { const items = JSON.parse(await fs.readFile(this.file, 'utf8')); return Array.isArray(items) ? items : []; } catch { return []; }
  }
  async write(items) {
    const cutoff = this.now() - TTL;
    items = items.filter(item => item.at >= cutoff).slice(-MAX_ITEMS);
    while (items.length > 1 && Buffer.byteLength(JSON.stringify(items)) > MAX_BYTES) items.shift();
    await fs.mkdir(path.dirname(this.file), {recursive: true});
    await fs.writeFile(this.file, JSON.stringify(items), {mode: 0o600});
    return items;
  }
  // Serializa lecturas y escrituras de la cola.
  exclusive(fn) { const run = this.busy.then(fn); this.busy = run.catch(() => {}); return run; }

  async capture(error) {
    if (!this.enabled) return false;
    const source = error && typeof error === 'object' ? error : {message: String(error)};
    const item = {id: crypto.randomUUID(), at: this.now(), payload: {}};
    for (const field of FIELDS) if (source[field] != null) item.payload[field] = this.redact(source[field]);
    item.payload.message ||= this.redact(source.name || 'Error');
    item.payload.title ||= item.payload.message.split('\n')[0].slice(0, 120);
    await this.exclusive(async () => { await this.write([...await this.read(), item]); });
    this.flush().catch(() => {});
    return true;
  }
  request(route, options = {}) {
    return this.fetch(this.base + route, {...options, headers: {'Content-Type': 'application/json', Authorization: `Bearer ${this.token()}`}});
  }
  // 2xx, 400 y 413 sacan el ítem de la cola (400/413 no se arreglan reintentando); 401/429 o un fallo de red cortan el lote.
  flush() {
    return this.exclusive(async () => {
      if (!this.enabled) return 0;
      let items = await this.read(), sent = 0;
      for (const item of [...items]) {
        let response;
        try { response = await this.request('/v1/errors', {method: 'POST', body: JSON.stringify(item.payload)}); } catch { break; }
        if (response.status === 401 || response.status === 429) break;
        if (response.ok || response.status === 400 || response.status === 413) { items = items.filter(other => other.id !== item.id); sent += 1; }
        else break;
      }
      if (sent) await this.write(items);
      this.schedule(items.length > 0);
      return sent;
    });
  }
  schedule(pending) {
    clearTimeout(this.timer); this.timer = null;
    if (pending) { this.timer = setTimeout(() => this.flush().catch(() => {}), this.retry); this.timer.unref?.(); }
  }
  async updates() {
    if (!this.enabled) return [];
    const response = await this.request('/v1/updates');
    if (!response.ok) return [];
    const body = await response.json();
    return Array.isArray(body) ? body : body.updates || [];
  }
  async ack(ids) {
    if (!this.enabled || !Array.isArray(ids) || !ids.length) return false;
    return (await this.request('/v1/updates/ack', {method: 'POST', body: JSON.stringify({ids})})).ok;
  }
  stop() { clearTimeout(this.timer); this.timer = null; }
}

module.exports = {AstralReporter, MAX_ITEMS, MAX_BYTES, TTL};
