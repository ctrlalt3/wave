const nodeFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const MAX_STACK = 16 * 1024, MAX_LOG = 20, MAX_QUEUE = 200, MAX_SESSION = 20, MAX_PER_KEY = 3, MAX_TEXT = 4000;
const TTL = 7 * 864e5, MIN_GAP = 60e3, BASE_WAIT = 15e3, MAX_WAIT = 30 * 60e3, TIMEOUT = 5000, PURGE_EVERY = 36e5;
const at = value => typeof value === 'function' ? value() : value;
// Name plus first frame without numbers or ids, so variable data does not defeat the dedupe.
function fingerprint(name, stack, message) {
  const frame = String(stack || '').split('\n').find(line => /^\s+at /.test(line)) || String(message || '');
  return `${name}|${frame.replace(/[0-9a-f]{8,}/gi, '#').replace(/\d+/g, '#')}`.slice(0, 300);
}
// Astral client: one small file per report, sent in series, never blocking the app.
function createReporter({dir, tokenFile, enabled, fetch, safe, info, endpoint = 'http://127.0.0.1:47821', fs = nodeFs, now = Date.now, timers = {set:setTimeout, clear:clearTimeout}}) {
  let count = null, session = 0, lastPurge = 0, failures = 0, timer = null, flushing = false, token = null, tokenBad = false, pendingIds = [];
  const seen = new Map(), lines = [];
  const canSend = () => { try { return !!enabled() && !tokenBad && fs.existsSync(at(tokenFile)); } catch { return false; } };
  const names = () => { try { return fs.readdirSync(at(dir)).filter(name => name.endsWith('.json')).sort(); } catch { return []; } };
  const drop = name => { try { fs.unlinkSync(path.join(at(dir), name)); } catch {} if (count) count--; };
  function purge() {
    lastPurge = now(); const list = names(); count = list.length;
    for (const name of list) if (!(now() - Number(name.split('-')[0]) <= TTL)) drop(name);
  }
  function schedule(delay) {
    if (timer || flushing || !count || !canSend()) return;
    timer = timers.set(() => { timer = null; flush(); }, delay ?? Math.min(BASE_WAIT * 2 ** failures, MAX_WAIT));
    timer.unref?.();
  }
  function enqueue(report) {
    fs.mkdirSync(at(dir), {recursive:true});
    if (count === null || now() - lastPurge > PURGE_EVERY) purge();
    if (count >= MAX_QUEUE) return false;
    const name = `${String(now()).padStart(15, '0')}-${crypto.randomBytes(4).toString('hex')}.json`;
    fs.writeFileSync(path.join(at(dir), name), JSON.stringify({...info, ...report, logs:lines.slice(-MAX_LOG).join('\n'), at:new Date(now()).toISOString()}), {mode:0o600});
    count++; schedule(); return true;
  }
  // Synchronous on purpose: it runs inside uncaughtException and before app.quit().
  function record(kind, error, extra = {}) {
    try {
      if (!enabled() || session >= MAX_SESSION) return false;
      const name = String(error?.name || 'Error'), message = String(error?.message ?? error ?? '').slice(0, 2000), stack = String(error?.stack || '').slice(0, MAX_STACK);
      const key = fingerprint(name, stack, message), t = now();
      const prev = seen.get(key);
      if (prev && (prev.n >= MAX_PER_KEY || t - prev.t < MIN_GAP)) return false;
      seen.set(key, {t, n:(prev?.n ?? 0) + 1}); if (seen.size > 50) seen.delete(seen.keys().next().value);
      if (!enqueue({kind, title:`${name}: ${message}`.slice(0, 200), message, stack, ...extra})) return false;
      session++; return true;
    } catch { return false; }
  }
  function suggest(text, section) {
    if (!enabled()) throw new Error('Activa el envío a Astral en Ajustes.');
    const message = String(text || '').trim().slice(0, MAX_TEXT); if (!message) throw new Error('Escribe tu sugerencia.');
    if (!enqueue({kind:'suggestion', title:message.split('\n')[0].slice(0, 120), message, stack:'', section:String(section || '').slice(0, 40)})) throw new Error('Hay demasiados informes pendientes.');
    flush(); return true;
  }
  function getToken() {
    if (token) return token;
    try { if (!safe.isEncryptionAvailable()) throw new Error('sin cifrado'); token = safe.decryptString(fs.readFileSync(at(tokenFile))); } catch { tokenBad = true; token = null; }
    return token;
  }
  function setToken(value) {
    if (typeof value !== 'string') throw new Error('Token no válido.');
    value = value.trim();
    if (!value) { try { fs.unlinkSync(at(tokenFile)); } catch {} token = null; return; }
    if (!safe.isEncryptionAvailable()) throw new Error('Este Mac no puede cifrar el token.');
    fs.mkdirSync(path.dirname(at(tokenFile)), {recursive:true});
    fs.writeFileSync(at(tokenFile), safe.encryptString(value), {mode:0o600});
    token = value; tokenBad = false; failures = 0; schedule(0);
  }
  const request = (route, key, body) => fetch(endpoint + route, {method:body ? 'POST' : 'GET', headers:{authorization:`Bearer ${key}`, ...(body && {'content-type':'application/json'})}, body, signal:AbortSignal.timeout(TIMEOUT)});
  async function flush() {
    if (flushing || !canSend()) return; flushing = true; let wait;
    if (timer) { timers.clear(timer); timer = null; }
    try {
      purge(); const key = getToken(); if (!key) return;
      for (const name of names()) {
        let body; try { body = fs.readFileSync(path.join(at(dir), name), 'utf8'); JSON.parse(body); } catch { drop(name); continue; }
        let res; try { res = await request('/v1/report', key, body); } catch { failures++; return; }
        if (res.ok) { drop(name); failures = 0; continue; }
        if (res.status === 400 || res.status === 413) { drop(name); continue; }
        failures++; const after = Number(res.headers?.get?.('retry-after'));
        if (res.status === 429 && after > 0) wait = Math.min(after * 1000, MAX_WAIT);
        return;
      }
    } finally { flushing = false; schedule(wait); }
  }
  async function updates() {
    try {
      const key = canSend() && getToken(); if (!key) return {count:0};
      const res = await request(`/v1/updates?app=${encodeURIComponent(info.app)}`, key); if (!res.ok) return {count:0};
      const data = await res.json(), list = Array.isArray(data) ? data : data.updates || data.items || [];
      pendingIds = list.map(item => item?.id).filter(id => id != null); return {count:pendingIds.length};
    } catch { return {count:0}; }
  }
  async function ack() {
    const ids = pendingIds; pendingIds = []; if (!ids.length) return;
    try { const key = getToken(); if (key) await request('/v1/updates/ack', key, JSON.stringify({app:info.app, ids})); } catch {}
  }
  function start() { if (canSend()) { purge(); schedule(); } }
  function log(line) { lines.push(String(line).slice(0, 300)); if (lines.length > MAX_LOG) lines.shift(); }
  function status() { let hasToken = false; try { hasToken = fs.existsSync(at(tokenFile)); } catch {} return {enabled:!!enabled(), hasToken}; }
  return {record, suggest, setToken, flush, updates, ack, start, log, status};
}
module.exports = {createReporter, fingerprint};
