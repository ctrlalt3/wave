const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../../static/index.html'), 'utf8');
const source = html.match(/async function sdSyncRequest[\s\S]*?\n    }\n/)[0];

function web({code, token} = {}) {
  const store = new Map(token ? [['wave_device_token', token]] : []), calls = [];
  const fetch = async (url, options) => {
    calls.push(url);
    if (url === '/api/auth/enroll') return {ok: true, status: 201, json: async () => ({token: 'nuevo'})};
    const ok = options.headers.Authorization === 'Bearer nuevo';
    return {ok, status: ok ? 200 : 401};
  };
  const localStorage = {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)};
  const run = new Function('fetch', 'localStorage', 'prompt', `${source}; return sdSyncRequest;`)(fetch, localStorage, () => code ?? null);
  return {run, calls, store};
}

test('web: una playlist de Spotify pide código, da de alta el navegador y reintenta', async () => {
  const {run, calls, store} = web({code: 'ABC123'});
  assert.equal((await run('Viernes')).status, 200);
  assert.deepEqual(calls, ['/api/playlist/sync', '/api/auth/enroll', '/api/playlist/sync']);
  assert.equal(store.get('wave_device_token'), 'nuevo');
});

test('web: con el navegador ya dado de alta no pide nada', async () => {
  const {run, calls} = web({token: 'nuevo'});
  assert.equal((await run('Viernes')).status, 200);
  assert.deepEqual(calls, ['/api/playlist/sync']);
});

test('web: si se cancela el código lo explica', async () => {
  await assert.rejects(web().run('Viernes'), /no está dado de alta/);
});
