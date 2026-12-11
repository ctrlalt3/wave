// Recoge del relay de Wave los errores del iPhone y los reenvía a Astral por el reporter local.
// Ciclo: GET (peek) → POST /v1/errors → ack de los ids con 2xx, 400 o 413. Solo arranca con
// ASTRAL_TOKEN, RELAY_TOKEN y WAVE_RELAY_URL; ante 404 o errores espera más, hasta 30 min, sin logs.
const fs = require('node:fs/promises');
const path = require('node:path');

const INTERVAL = 5 * 60 * 1000, MAX_BACKOFF = 30 * 60 * 1000, GAP = 1100, TTL = 7 * 24 * 3600 * 1000;

class AstralRelay {
  constructor({dir, reporter, base, relayToken, bearer = () => null, fetch = globalThis.fetch, now = Date.now, interval = INTERVAL, maxBackoff = MAX_BACKOFF, gap = GAP}) {
    Object.assign(this, {reporter, relayToken, bearer, fetch, now, interval, maxBackoff, gap});
    this.base = base ? String(base).replace(/\/?$/, '/') : '';
    this.file = path.join(dir, 'astral-relay-forwarded.json');
    this.timer = null; this.failures = 0; this.stopped = false;
  }
  get enabled() { return Boolean(this.reporter?.enabled && this.relayToken && this.base); }
  start() {
    if (!this.enabled) return false;
    this.stopped = false; this.poll();
    return true;
  }
  async poll() {
    let ok = false;
    try { ok = await this.cycle(); } catch {}
    this.failures = ok ? 0 : this.failures + 1;
    if (this.stopped) return;
    this.timer = setTimeout(() => this.poll(), Math.min(this.interval * 2 ** this.failures, this.maxBackoff));
    this.timer.unref?.();
  }
  relay(route, options = {}) {
    const headers = {'Content-Type': 'application/json', 'X-Relay-Token': this.relayToken};
    const bearer = this.bearer();
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    return this.fetch(new URL(route, this.base).href, {...options, headers});
  }
  async forwarded() {
    try { const ids = JSON.parse(await fs.readFile(this.file, 'utf8')); return ids && typeof ids === 'object' ? ids : {}; } catch { return {}; }
  }
  async save(ids) {
    const cutoff = this.now() - TTL;
    for (const id of Object.keys(ids)) if (!(ids[id] >= cutoff)) delete ids[id];
    await fs.mkdir(path.dirname(this.file), {recursive: true});
    await fs.writeFile(this.file, JSON.stringify(ids), {mode: 0o600});
  }
  // Lo que llega del iPhone se vuelve a redactar aquí: el redact de Swift es más flojo.
  clean(payload) {
    const out = {};
    for (const [key, value] of Object.entries(payload || {})) out[key] = typeof value === 'string' ? this.reporter.redact(value) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' ? this.reporter.redact(v) : v])) : value;
    return out;
  }
  // Devuelve false si algo falló (relay caído, 401/429 de Astral o ack perdido) para aplicar backoff.
  async cycle() {
    const response = await this.relay('api/relay/errors');
    if (!response.ok) return false;
    const {items = []} = await response.json();
    // Los ids ya reenviados cuyo ack se perdió no se vuelven a enviar a Astral.
    const ids = await this.forwarded(), acks = items.filter(item => ids[item.id]).map(item => item.id);
    let complete = true, sent = 0;
    for (const item of items) {
      if (ids[item.id]) continue;
      if (sent++) await new Promise(resolve => setTimeout(resolve, this.gap));
      let result;
      try { result = await this.reporter.request('/v1/errors', {method: 'POST', body: JSON.stringify(this.clean(item.payload))}); } catch { complete = false; break; }
      if (result.status === 400 || result.status === 413) console.warn(`[astral-relay] Astral rechazó ${item.id} (${result.status}); se descarta.`);
      else if (!result.ok) { complete = false; break; }
      ids[item.id] = this.now(); acks.push(item.id);
    }
    await this.save(ids);
    if (!acks.length) return complete;
    const ack = await this.relay('api/relay/errors/ack', {method: 'POST', body: JSON.stringify({ids: acks})});
    if (!ack.ok) return false;
    for (const id of acks) delete ids[id];
    await this.save(ids);
    return complete;
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.timer = null; }
}

module.exports = {AstralRelay, INTERVAL, MAX_BACKOFF};
