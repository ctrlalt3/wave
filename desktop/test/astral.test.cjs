const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createReporter, fingerprint} = require('../astral.cjs');

function setup({enabled = true, token = true, replies = []} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astral-')), tokenFile = path.join(root, 'token');
  if (token) fs.writeFileSync(tokenFile, 'cifrado');
  const calls = {fetch: [], decrypt: 0, timers: []}, clock = {t: 1e12};
  const safe = {isEncryptionAvailable: () => true, decryptString: () => { calls.decrypt++; return 'secreto'; }, encryptString: value => Buffer.from(value)};
  const fetch = async (url, options) => { calls.fetch.push({url, options}); const reply = replies.shift() ?? {ok: true, status: 200}; if (reply instanceof Error) throw reply; return reply; };
  const timers = {set: (fn, ms) => { const timer = {fn, ms, unref() {}}; calls.timers.push(timer); return timer; }, clear: () => {}};
  const reporter = createReporter({dir: path.join(root, 'q'), tokenFile, enabled: () => enabled, fetch, safe, info: {app: 'Wave Desktop'}, now: () => clock.t, timers});
  const queue = () => fs.existsSync(path.join(root, 'q')) ? fs.readdirSync(path.join(root, 'q')) : [];
  const named = (kind, i) => { const error = new Error('m'); error.name = `E${i}`; return reporter.record(kind, error); };
  return {reporter, calls, clock, queue, named};
}

test('el deduplicado ignora números e ids', () => {
  assert.equal(fingerprint('TypeError', 'x\n    at f (file:10:5)'), fingerprint('TypeError', 'x\n    at f (file:99:1)'));
});

test('sin interruptor no se guarda nada y nunca se toca el cifrado', () => {
  const {reporter, calls, queue} = setup({enabled: false});
  assert.equal(reporter.record('bug', new Error('a')), false);
  assert.equal(queue().length, 0); assert.equal(calls.decrypt, 0); assert.equal(calls.timers.length, 0);
});

test('límite por sesión y mínimo entre informes iguales', () => {
  const {reporter, queue, named} = setup({token: false});
  assert.equal(reporter.record('bug', new Error('a')), true);
  assert.equal(reporter.record('bug', new Error('a')), false);
  for (let i = 0; i < 40; i++) named('bug', i);
  assert.equal(queue().length, 20);
});

test('sin token no hay temporizador; con token se arma uno solo y sin descifrar', () => {
  const none = setup({token: false}); none.reporter.record('bug', new Error('a'));
  assert.equal(none.calls.timers.length, 0);
  const s = setup(); s.named('bug', 1); s.named('bug', 2);
  assert.equal(s.calls.timers.length, 1); assert.equal(s.calls.decrypt, 0);
});

test('el ciclo se corta en el primer fallo reintentable', async () => {
  const {calls, queue, named, reporter} = setup({replies: [{ok: false, status: 400}, {ok: false, status: 429, headers: {get: () => '90'}}]});
  for (let i = 0; i < 3; i++) named('bug', i);
  await reporter.flush();
  assert.equal(calls.fetch.length, 2); assert.equal(queue().length, 2);
  assert.equal(calls.timers.at(-1).ms, 90e3); assert.equal(calls.fetch[0].options.headers.authorization, 'Bearer secreto');
});

test('la sugerencia se encola y se envía', async () => {
  const {reporter, calls, queue} = setup();
  reporter.suggest('Más temas', 'local'); await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(JSON.parse(calls.fetch[0].options.body).kind, 'suggestion'); assert.equal(queue().length, 0);
});
