const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../../static/index.html'), 'utf8');
const source = ['sdDeviceFetch', 'sdSyncRequest']
  .map(name => html.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n    }\\n`))[0]).join('\n');

function web({token} = {}) {
  const store = new Map(token ? [['wave_device_token', token]] : []), calls = [];
  const fetch = async (url, options) => {
    calls.push(url);
    const ok = options.headers.Authorization === 'Bearer nuevo';
    return {ok, status: ok ? 200 : 401};
  };
  const localStorage = {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)};
  // waveEnroll abre la pantalla de acceso; aquí basta con que deje guardada la llave.
  const waveEnroll = async () => { calls.push('/api/auth/enroll'); store.set('wave_device_token', 'nuevo'); };
  const run = new Function('fetch', 'localStorage', 'waveEnroll', `${source}; return sdSyncRequest;`)(fetch, localStorage, waveEnroll);
  return {run, calls, store};
}

test('web: una playlist de Spotify sin llave da de alta el navegador y reintenta', async () => {
  const {run, calls, store} = web();
  assert.equal((await run('Viernes')).status, 200);
  assert.deepEqual(calls, ['/api/playlist/sync', '/api/auth/enroll', '/api/playlist/sync']);
  assert.equal(store.get('wave_device_token'), 'nuevo');
});

test('web: con el navegador ya dado de alta no pide nada', async () => {
  const {run, calls} = web({token: 'nuevo'});
  assert.equal((await run('Viernes')).status, 200);
  assert.deepEqual(calls, ['/api/playlist/sync']);
});
