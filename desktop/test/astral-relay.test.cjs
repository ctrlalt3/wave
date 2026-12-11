const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {AstralReporter} = require('../astral-reporter.cjs');
const {AstralRelay} = require('../astral-relay.cjs');

async function serve(t, handler) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', d => body += d);
    req.on('end', () => {
      const call = {method: req.method, url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null};
      calls.push(call);
      const [status, reply = {}] = handler(call);
      res.writeHead(status, {'Content-Type': 'application/json'}); res.end(JSON.stringify(reply));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  return {calls, url: `http://127.0.0.1:${srv.address().port}`};
}

// Relay falso con peek/ack reales y Astral falso que responde según el título del ítem.
async function setup(t, {relayStatus = 200, ackStatus = 200, astral = () => 201, relayToken = 'relay-tok', astralToken = 'astral-tok'} = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astral-relay-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const state = {items: [], relayStatus, ackStatus};
  const relay = await serve(t, call => {
    if (call.method === 'GET') return state.relayStatus === 200 ? [200, {items: state.items}] : [state.relayStatus];
    if (state.ackStatus !== 200) return [state.ackStatus];
    state.items = state.items.filter(item => !call.body.ids.includes(item.id));
    return [200, {removed: call.body.ids.length}];
  });
  const target = await serve(t, call => [astral(call.body)]);
  const reporter = new AstralReporter({dir, base: target.url, token: () => astralToken});
  const poller = new AstralRelay({dir, reporter, base: relay.url, relayToken, bearer: () => 'device-tok', gap: 0});
  t.after(() => poller.stop());
  const add = (...titles) => state.items.push(...titles.map(title => ({id: `id-${title}`, received: 0, payload: {title, message: title}})));
  return {state, relay, target, poller, add, forwarded: () => poller.forwarded()};
}

test('sin RELAY_TOKEN, URL o token de Astral no arranca', async t => {
  for (const options of [{relayToken: ''}, {astralToken: ''}]) {
    const {poller, relay} = await setup(t, options);
    assert.equal(poller.start(), false);
    assert.equal(relay.calls.length, 0);
  }
  const {poller} = await setup(t);
  poller.base = '';
  assert.equal(poller.start(), false);
});

test('peek → reenvío → ack con Bearer y X-Relay-Token', async t => {
  const {state, relay, target, poller, add, forwarded} = await setup(t);
  add('a', 'b');
  assert.equal(await poller.cycle(), true);
  assert.deepEqual(target.calls.map(c => c.body.title), ['a', 'b']);
  assert.equal(target.calls[0].url, '/v1/errors');
  assert.equal(target.calls[0].headers.authorization, 'Bearer astral-tok');
  assert.equal(relay.calls[0].headers['x-relay-token'], 'relay-tok');
  assert.equal(relay.calls[0].headers.authorization, 'Bearer device-tok');
  assert.deepEqual(relay.calls[1].body, {ids: ['id-a', 'id-b']});
  assert.deepEqual(state.items, []);
  assert.deepEqual(await forwarded(), {});
});

test('si el ack se pierde no duplica en Astral y reintenta el ack', async t => {
  const {state, target, poller, add, forwarded} = await setup(t, {ackStatus: 500});
  add('a');
  assert.equal(await poller.cycle(), false);
  assert.ok((await forwarded())['id-a']);
  state.ackStatus = 200;
  assert.equal(await poller.cycle(), true);
  assert.equal(target.calls.length, 1);
  assert.deepEqual(state.items, []);
  assert.deepEqual(await forwarded(), {});
});

test('400/413 se descartan con ack; 401/429 cortan el lote y el ítem queda', async t => {
  const status = {bad: 400, big: 413, auth: 401, later: 201};
  const {state, target, poller, add} = await setup(t, {astral: body => status[body.title]});
  t.mock.method(console, 'warn', () => {});
  add('bad', 'big', 'auth', 'later');
  assert.equal(await poller.cycle(), false);
  assert.deepEqual(target.calls.map(c => c.body.title), ['bad', 'big', 'auth']);
  assert.deepEqual(state.items.map(i => i.id), ['id-auth', 'id-later']);
  status.auth = 429;
  await poller.cycle();
  assert.deepEqual(state.items.map(i => i.id), ['id-auth', 'id-later']);
});

test('404 del relay aplica backoff hasta 30 min sin logs', async t => {
  const {poller, relay} = await setup(t, {relayStatus: 404});
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await poller.cycle(), false);
  assert.equal(relay.calls.length, 1);
  const results = [false, false, false, false, true];
  t.mock.method(poller, 'cycle', async () => results.shift());
  const delays = [];
  t.mock.method(global, 'setTimeout', (_fn, ms) => { delays.push(ms); return {unref() {}}; });
  for (let i = 0; i < 5; i++) await poller.poll();
  t.mock.restoreAll();
  assert.deepEqual(delays, [10, 20, 30, 30, 5].map(m => m * 60 * 1000));
  assert.equal(warn.mock.callCount(), 0);
});

test('stop() cancela el siguiente sondeo', async t => {
  const {poller, relay} = await setup(t);
  poller.start(); poller.stop();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setTimeout(r, 50));
  assert.equal(poller.timer, null);
  assert.equal(relay.calls.length <= 1, true);
});

test('el desktop vuelve a redactar lo que llega del iPhone antes de reenviarlo', async t => {
  const {state, target, poller} = await setup(t);
  state.items.push({id: 'x', received: 0, payload: {title: 't', message: '{"access_token":"SECRET123456"} Cookie: sp_dc=COOKIEVAL', extra: {url: '/cb?code=OAUTHCODE'}}});
  await poller.cycle();
  const sent = JSON.stringify(target.calls[0].body);
  assert.doesNotMatch(sent, /SECRET123456|COOKIEVAL|OAUTHCODE/);
});
