const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createRelayPoller} = require('../relay-poller.cjs');

const env = {ASTRAL_TOKEN: 'a', RELAY_TOKEN: 'r', WAVE_RELAY_URL: 'http://relay.test/wave/'};
const json = (status, body) => ({ok: status >= 200 && status < 300, status, json: async () => body});
function setup({e = env, items = [{id: '1', received: 5, app: 'Wave iOS', message: 'x'}], astral = [], ackStatus = 200} = {}) {
  const stateFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'relay-')), 'seen.json'), calls = [], timers = [];
  const fetch = async (url, options) => {
    calls.push({url, options});
    if (url.endsWith('/api/relay/reports')) return json(200, {items});
    if (url.endsWith('/api/relay/ack')) return json(ackStatus, {});
    return astral.shift() ?? json(200, {});
  };
  const poller = createRelayPoller({env: e, fetch, stateFile, timers: {set: (fn, ms) => { const t = {fn, ms, unref() {}}; timers.push(t); return t; }, clear() {}}});
  return {poller, calls, timers, stateFile};
}

test('sin alguna de las tres variables no hace nada', async () => {
  for (const key of Object.keys(env)) {
    const {poller, calls, timers} = setup({e: {...env, [key]: ''}});
    assert.equal(poller.start(), false); await poller.tick();
    assert.equal(calls.length, 0); assert.equal(timers.length, 0);
  }
});

test('reenvía a Astral con su token y confirma solo lo aceptado', async () => {
  const {poller, calls} = setup();
  assert.equal(await poller.tick(), true);
  assert.deepEqual(calls.map(c => c.url), ['http://relay.test/wave/api/relay/reports', 'http://127.0.0.1:47821/v1/report', 'http://relay.test/wave/api/relay/ack']);
  assert.equal(calls[0].options.headers['x-relay-token'], 'r');
  assert.equal(calls[1].options.headers.authorization, 'Bearer a');
  assert.deepEqual(JSON.parse(calls[1].options.body), {app: 'Wave iOS', message: 'x'});
  assert.deepEqual(JSON.parse(calls[2].options.body), {ids: ['1']});
});

test('si Astral falla no hay ack y se espera con backoff', async () => {
  const {poller, calls, timers} = setup({astral: [json(503, {})]});
  poller.start(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  assert.equal(calls.some(c => c.url.endsWith('/ack')), false);
  assert.equal(timers.at(-1).ms, 10 * 60e3);
});

test('si se pierde el ack no se duplica en Astral al reintentar', async () => {
  const {poller, calls} = setup({ackStatus: 500});
  assert.equal(await poller.tick(), false);
  assert.equal(await poller.tick(), false);
  assert.equal(calls.filter(c => c.url.endsWith('/v1/report')).length, 1);
});

test('400 de Astral se descarta con ack; el sondeo se arma cada 5 min y stop lo para', async () => {
  const {poller, calls, timers} = setup({astral: [json(400, {})]});
  assert.equal(await poller.tick(), true);
  assert.ok(calls.some(c => c.url.endsWith('/ack')));
  poller.start(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  assert.equal(timers.length, 1); assert.equal(timers[0].ms, 5 * 60e3);
  poller.stop(); await poller.tick();
  assert.equal(timers.length, 1);
});
