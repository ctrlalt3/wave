const nodeFs = require('node:fs');
const path = require('node:path');
const EVERY = 5 * 60e3, MAX_WAIT = 30 * 60e3, TIMEOUT = 10e3, MAX_SEEN = 500;
const at = value => typeof value === 'function' ? value() : value;
// Polls the Wave server relay (reports from a real iPhone) and forwards them to the local Astral.
// Only runs when ASTRAL_TOKEN, RELAY_TOKEN and WAVE_RELAY_URL are all set, so by default it never touches production.
// `bearer` (optional) is the device token for servers that enforce device auth.
// Cycle: GET (peek) -> POST to Astral -> ack only what Astral accepted. Stops at the first retryable failure.
function createRelayPoller({env = process.env, fetch, stateFile, astral = 'http://127.0.0.1:47821', bearer, fs = nodeFs, every = EVERY, timers = {set:setTimeout, clear:clearTimeout}}) {
  const astralToken = String(env.ASTRAL_TOKEN || '').trim(), relayToken = String(env.RELAY_TOKEN || '').trim();
  let relayUrl = String(env.WAVE_RELAY_URL || '').trim().replace(/\/+$/, '');
  const active = !!(astralToken && relayToken && /^https?:\/\//.test(relayUrl));
  let timer = null, failures = 0, running = false, stopped = true, seen = null;
  const loadSeen = () => { if (!seen) { try { seen = JSON.parse(fs.readFileSync(at(stateFile), 'utf8')).filter(id => typeof id === 'string'); } catch { seen = []; } } return seen; };
  const saveSeen = () => { try { seen = seen.slice(-MAX_SEEN); fs.mkdirSync(path.dirname(at(stateFile)), {recursive:true}); fs.writeFileSync(at(stateFile), JSON.stringify(seen), {mode:0o600}); } catch {} };
  const relay = (route, body) => fetch(relayUrl + route, {method:body ? 'POST' : 'GET', headers:{'x-relay-token':relayToken, ...(at(bearer) && {authorization:`Bearer ${at(bearer)}`}), ...(body && {'content-type':'application/json'})}, body, signal:AbortSignal.timeout(TIMEOUT)});
  async function tick() {
    if (!active || running) return false; running = true; let ok = true;
    try {
      const res = await relay('/api/relay/reports'); if (!res.ok) throw new Error(String(res.status));
      const items = (await res.json()).items || [], done = [], known = loadSeen();
      for (const {id, received, ...report} of items) {
        if (typeof id !== 'string') continue;
        if (!known.includes(id)) {
          const out = await fetch(astral + '/v1/report', {method:'POST', headers:{authorization:`Bearer ${astralToken}`, 'content-type':'application/json'}, body:JSON.stringify(report), signal:AbortSignal.timeout(TIMEOUT)});
          if (out.status === 400 || out.status === 413) { /* Astral will never accept it: drop it */ }
          else if (!out.ok) { ok = false; break; }
          known.push(id); saveSeen();
        }
        done.push(id);
      }
      if (done.length) { const ack = await relay('/api/relay/ack', JSON.stringify({ids:done})); if (ack.ok) { seen = known.filter(id => !done.includes(id)); saveSeen(); } else ok = false; }
    } catch { ok = false; } finally { running = false; failures = ok ? 0 : failures + 1; schedule(); }
    return ok;
  }
  function schedule() {
    if (stopped || timer) return;
    timer = timers.set(() => { timer = null; tick(); }, Math.min(every * 2 ** failures, MAX_WAIT)); timer.unref?.();
  }
  function start() { if (!active || !stopped) return false; stopped = false; tick(); return true; }
  function stop() { stopped = true; if (timer) { timers.clear(timer); timer = null; } }
  return {start, stop, tick, active};
}
module.exports = {createRelayPoller};
