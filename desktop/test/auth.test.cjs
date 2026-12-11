const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const {serverURL} = require('../library.cjs'); const {ServerLibrary} = require('../server-client.cjs'); const {DeviceToken} = require('../device-token.cjs');
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json', ...headers}});

test('http solo se acepta en loopback, red privada y .local; https siempre', () => {
  for (const ok of ['http://localhost:5002', 'http://127.0.0.1:5002', 'http://[::1]:5002', 'http://192.168.1.20', 'http://10.0.0.5', 'http://172.16.0.1', 'http://wave.local', 'https://example.com']) assert.doesNotThrow(() => serverURL(ok), ok);
  for (const bad of ['http://example.com', 'http://8.8.8.8', 'http://172.32.0.1', 'http://192.169.1.1', 'http://localhost.evil.com']) assert.throws(() => serverURL(bad), /https/, bad);
});

test('el token se cifra en disco, se ata al servidor y se puede quitar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wave-token-'));
  const safeStorage = {isEncryptionAvailable: () => true, encryptString: s => Buffer.from('enc:' + Buffer.from(s).toString('base64')), decryptString: b => Buffer.from(b.toString().slice(4), 'base64').toString()};
  const store = new DeviceToken({userData: dir, safeStorage}); await store.save('https://a.example/', 'secret-token-123456');
  assert.equal(fs.readFileSync(store.file).includes('secret-token-123456'), false);
  const again = await new DeviceToken({userData: dir, safeStorage}).load();
  assert.equal(again.for('https://a.example/'), 'secret-token-123456'); assert.equal(again.for('https://b.example/'), null);
  await again.clear(); assert.equal((await new DeviceToken({userData: dir, safeStorage}).load()).for('https://a.example/'), null);
  await assert.rejects(new DeviceToken({userData: dir, safeStorage: {...safeStorage, isEncryptionAvailable: () => false}}).save('x', 'y'), /llavero/);
});

test('las peticiones llevan Authorization, sin token no, y no se sigue una redirección a otro origen', async () => {
  const seen = [];
  const fetcher = async (url, o) => { seen.push([url, o.headers?.Authorization]); if (url.endsWith('/api/x')) return json({ok: 1}); if (url.endsWith('/api/out')) return new Response(null, {status: 302, headers: {location: 'https://evil.example/steal'}}); if (url.endsWith('/api/in')) return new Response(null, {status: 302, headers: {location: '/wave/api/x'}}); if (url.endsWith('/api/no')) return json({error: 'no'}, 401); throw Error(url); };
  const withToken = new ServerLibrary('https://s.example/wave/', fetcher, () => 'tok'); const plain = new ServerLibrary('https://s.example/wave/', fetcher);
  await withToken.request('api/x'); await plain.request('api/x');
  assert.equal(seen[0][1], 'Bearer tok'); assert.equal(seen[1][1], undefined);
  await withToken.request('api/in'); assert.equal(seen.at(-1)[0], 'https://s.example/wave/api/x'); assert.equal(seen.at(-1)[1], 'Bearer tok');
  seen.length = 0; await assert.rejects(withToken.request('api/out'), /redirigido/); assert.equal(seen.some(([u]) => u.includes('evil')), false);
  await assert.rejects(withToken.request('api/no'), /no te reconoce/);
});

test('el alta envía el código sin token y devuelve el token', async () => {
  let call; const server = new ServerLibrary('https://s.example/', async (url, o) => { call = [url, o]; return json({token: 'x'.repeat(40)}); }, () => 'old');
  assert.equal(await server.enroll(' ABCD1234 ', 'Mac'), 'x'.repeat(40));
  assert.equal(call[0], 'https://s.example/api/auth/enroll'); assert.equal(call[1].headers.Authorization, undefined); assert.equal(JSON.parse(call[1].body).code, 'ABCD1234');
});
