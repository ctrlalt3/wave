const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {AstralReporter, MAX_ITEMS, TTL} = require('../astral-reporter.cjs');

async function setup(t, {status = 201, token = 'tok-secreto-123'} = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astral-'));
  const calls = [], state = {status, updates: [{id: 'u1'}]};
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', d => body += d);
    req.on('end', () => {
      calls.push({method: req.method, url: req.url, auth: req.headers.authorization, body});
      res.writeHead(state.status, {'Content-Type': 'application/json'});
      res.end(req.url === '/v1/updates' ? JSON.stringify({updates: state.updates}) : '{}');
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(async () => { srv.close(); await fs.rm(dir, {recursive: true, force: true}); });
  const reporter = new AstralReporter({dir, base: `http://127.0.0.1:${srv.address().port}`, token: () => token, secrets: () => [token], home: '/Users/ana', retry: 20});
  t.after(() => reporter.stop());
  return {dir, calls, state, reporter, queue: async () => JSON.parse(await fs.readFile(reporter.file, 'utf8'))};
}

test('sin token queda inactivo: no encola ni envía', async t => {
  const {reporter, calls} = await setup(t, {token: ''});
  assert.equal(await reporter.capture(new Error('x')), false);
  await assert.rejects(fs.access(reporter.file));
  assert.equal(calls.length, 0);
  assert.deepEqual(await reporter.updates(), []);
});

test('encola, envía con Bearer y vacía la cola', async t => {
  const {reporter, calls, queue} = await setup(t);
  await reporter.capture({message: 'falló', stack: 'at x'});
  await reporter.flush();
  assert.equal(calls[0].url, '/v1/errors');
  assert.equal(calls[0].auth, 'Bearer tok-secreto-123');
  assert.equal(JSON.parse(calls[0].body).message, 'falló');
  assert.deepEqual(await queue(), []);
});

test('reintenta si el envío falla y 400 se descarta', async t => {
  const {reporter, state, queue} = await setup(t, {status: 500});
  await reporter.capture({message: 'a'});
  await reporter.flush();
  assert.equal((await queue()).length, 1);
  state.status = 201;
  await reporter.flush();
  assert.equal((await queue()).length, 0);
  state.status = 400;
  await reporter.capture({message: 'b'});
  await reporter.flush();
  assert.equal((await queue()).length, 0);
});

test('401 corta el lote y conserva la cola', async t => {
  const {reporter, calls, queue} = await setup(t, {status: 401});
  await reporter.capture({message: 'a'}); await reporter.capture({message: 'b'});
  await reporter.flush();
  assert.equal((await queue()).length, 2);
  assert.ok(calls.filter(c => c.url === '/v1/errors').length < 4);
});

test('redacta secretos, Bearer y home antes de escribir', async t => {
  const {reporter, queue, state} = await setup(t, {status: 500});
  await reporter.capture({message: 'Authorization: Bearer xyzxyzxyzxyz', stack: 'en /Users/ana/Music/a.mp3 con tok-secreto-123', extra: {access_token: 'abc12345'}});
  const [item] = await queue();
  const text = JSON.stringify(item);  assert.match(text, /\[oculto\]/);
  assert.doesNotMatch(text, /xyzxyzxyzxyz|tok-secreto-123|abc12345|\/Users\/ana/);
  assert.match(item.payload.stack, /~\/Music\/a\.mp3/);
  state.status = 201;
});

test('cola acotada por ítems y TTL', async t => {
  const {reporter, queue, state} = await setup(t, {status: 500});
  for (let i = 0; i < MAX_ITEMS + 5; i++) await reporter.capture({message: 'e' + i});
  assert.equal((await queue()).length, MAX_ITEMS);
  reporter.now = () => Date.now() + TTL + 1000;
  await reporter.capture({message: 'nuevo'});
  assert.equal((await queue()).length, 1);
  state.status = 201;
});

test('env limpio de wave-debug: un error de wave_eval no se envía a Astral', async t => {
  const src = await fs.readFile(path.join(__dirname, '../mcp/server.cjs'), 'utf8');
  assert.match(src, /if \(!real\) for \(const key of \['ASTRAL_TOKEN','RELAY_TOKEN','RELAY_READ_TOKEN','WAVE_RELAY_URL','RELAY_PUBLISH_TOKEN'\]\) delete env\[key\]/);
  const env = {ASTRAL_TOKEN: 'tok-real', RELAY_TOKEN: 'r', WAVE_RELAY_URL: 'https://x'};
  for (const key of ['ASTRAL_TOKEN', 'RELAY_TOKEN', 'WAVE_RELAY_URL']) delete env[key];
  const {dir, calls} = await setup(t);
  const reporter = new AstralReporter({dir, base: 'http://127.0.0.1:1', token: () => env.ASTRAL_TOKEN, fetch: async (...a) => { calls.push(a); return {status: 201}; }});
  t.after(() => reporter.stop());
  assert.equal(await reporter.capture(new Error('wave_eval: boom')), false);
  await reporter.flush();
  assert.equal(calls.length, 0);
  await assert.rejects(fs.access(reporter.file));
});

test('updates y ack', async t => {
  const {reporter, calls} = await setup(t);
  assert.deepEqual(await reporter.updates(), [{id: 'u1'}]);
  assert.equal(await reporter.ack(['u1']), true);
  const ack = calls.find(c => c.url === '/v1/updates/ack');
  assert.deepEqual(JSON.parse(ack.body), {ids: ['u1']});
  assert.equal(await reporter.ack([]), false);
});

test('redact.cjs no depende de zod y tapa cookie, ?code= y JWT', () => {
  const {redact} = require('../redact.cjs');
  const text = redact('GET /cb?code=abc123xyz Cookie: sp_dc=SECRETVALUE jwt eyJhbGciOi.eyJzdWIi.sig1234');
  assert.doesNotMatch(text, /abc123xyz|SECRETVALUE|eyJhbGciOi/);
  assert.ok(require('../package.json').build.files.includes('redact.cjs'));
});
