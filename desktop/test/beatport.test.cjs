// Cliente de Beatport y cancelación de descargas, sin red y con credenciales falsas en un temporal.
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {BeatportClient, parseBeatportUrl} = require('../beatport-client.cjs');

const now = () => Math.floor(Date.now() / 1000);
const json = (body, status = 200, headers) => new Response(JSON.stringify(body), {status, headers});
const TRACK = {id: 7, name: 'Genesis', mix_name: 'Original Mix', slug: 'genesis', artists: [{name: 'BYORN'}], bpm: 150, key: {camelot_number: 8, camelot_letter: 'A', name: 'A Minor'}, genre: {name: 'Hard Techno'}, length_ms: 300000, sample_url: 'https://geo-samples.beatport.com/a.mp3'};

async function setup(t, handler, credentials = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wave-bp-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'beatportdl-credentials.json');
  const write = value => fs.writeFile(file, JSON.stringify(value), {mode: 0o600});
  const base = {access_token: 'old-access', refresh_token: 'old-refresh', expires_in: 36000, issued_at: now(), token_type: 'Bearer', scope: 'app:docs', login_id: 'abc', ...credentials};
  await write(base);
  const calls = {api: [], token: []};
  const client = new BeatportClient({credentialsDir: () => dir, delays: [1, 1], timeout: 200, fetch: async (url, options = {}) => {
    if (url.includes('/docs/')) return new Response('');
    const list = url.includes('/auth/o/token/') ? calls.token : calls.api;
    list.push({url, options});
    return handler({url, options, n: list.length, auth: options.headers?.Authorization, isToken: list === calls.token, write, base});
  }});
  return {client, calls, dir, file, base};
}
const renewed = () => json({access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 36000, token_type: 'Bearer', scope: 'app:docs'});

test('normaliza BPM, tono, género, duración y muestra', async t => {
  const {client} = await setup(t, () => json({tracks: [TRACK]}));
  const [track] = (await client.search('byorn')).items;
  assert.deepEqual([track.bpm, track.camelot, track.genre, track.length, track.sample], [150, '8A', 'Hard Techno', 300000, true]);
  assert.equal(client.sampleUrl(7), TRACK.sample_url);
  client.samples.set('8', 'https://evil.example/a.mp3');
  assert.equal(client.sampleUrl(8), null);
});

test('enlaces de Beatport', () => {
  for (const [url, type, id] of [
    ['https://www.beatport.com/track/x/1', 'tracks', 1], ['https://www.beatport.com/release/x/2', 'releases', 2],
    ['https://www.beatport.com/chart/x/3', 'charts', 3], ['https://www.beatport.com/playlists/share/4', 'playlists', 4],
    ['https://www.beatport.com/library/playlists/5', 'playlists', 5], ['https://www.beatport.com/artist/x/6', 'artists', 6],
    ['https://www.beatport.com/label/x/7', 'labels', 7],
  ]) assert.deepEqual(parseBeatportUrl(url), {type, id}, url);
  assert.equal(parseBeatportUrl('https://soundcloud.com/a/b'), null);
});

test('token caducado: una sola renovación, conserva los campos y no registra tokens', async t => {
  const logged = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, name, (...a) => logged.push(a.join(' ')));
  const {client, calls, file, dir} = await setup(t, ({isToken}) => isToken ? renewed() : json({tracks: []}), {issued_at: now() - 90000});
  await Promise.all(Array.from({length: 5}, () => client.search('byorn')));
  assert.equal(calls.token.length, 1);
  assert.ok(calls.api.every(c => c.options.headers.Authorization === 'Bearer new-access'));
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(saved.access_token, 'new-access'); assert.equal(saved.refresh_token, 'new-refresh'); assert.equal(saved.login_id, 'abc');
  assert.ok(saved.issued_at >= now() - 5);
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(await fs.readdir(dir), ['beatportdl-credentials.json']);
  assert.deepEqual(logged, []);
});

test('401 en varias peticiones a la vez: renueva una vez y repite', async t => {
  const {client, calls} = await setup(t, async ({isToken, auth}) => {
    if (isToken) return renewed();
    return auth === 'Bearer new-access' ? json({tracks: [TRACK]}) : json({detail: 'no'}, 401);
  });
  const results = await Promise.all(Array.from({length: 4}, () => client.search('byorn')));
  assert.ok(results.every(r => r.items.length === 1));
  assert.equal(calls.token.length, 1);
});

test('si beatportdl ya renovó el archivo, se usa sin renovar', async t => {
  const {client, calls} = await setup(t, async ({auth, write, base}) => {
    if (auth === 'Bearer old-access') { await write({...base, access_token: 'from-beatportdl'}); return json({}, 401); }
    return json({tracks: []});
  });
  await client.search('byorn');
  assert.equal(calls.token.length, 0);
  assert.equal(calls.api.at(-1).options.headers.Authorization, 'Bearer from-beatportdl');
});

test('renovación rechazada: mensaje claro sin tokens y archivo intacto', async t => {
  const {client, file} = await setup(t, () => json({error: 'invalid_grant'}, 400), {issued_at: 0});
  const before = await fs.readFile(file, 'utf8');
  await assert.rejects(client.search('byorn'), error => /sesión de Beatport ha caducado/.test(error.message) && !/old-/.test(error.message));
  assert.equal(await fs.readFile(file, 'utf8'), before);
});

test('reintenta cortes de red, 429, 5xx y respuestas que no son JSON', async t => {
  const failures = [() => { throw new Error('net::ERR_NETWORK_CHANGED'); }, () => json({}, 429, {'retry-after': '0'}), () => json({}, 503), () => new Response('<html>')];
  for (const fail of failures) {
    const {client, calls} = await setup(t, ({n}) => n < 3 ? fail() : json({tracks: [TRACK]}));
    assert.equal((await client.search('byorn')).items.length, 1);
    assert.equal(calls.api.length, 3);
  }
});

test('cuando los reintentos se agotan, el error se entiende', async t => {
  for (const [fail, message] of [
    [() => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); }, /Revisa tu conexión/],
    [() => json({}, 429), /limitando/], [() => json({}, 502), /error 502/], [() => new Response('<html>'), /no entiende/],
    [() => json({otra: 1}), /no entiende/],
    [({options}) => new Promise((_r, reject) => { const keep = setTimeout(() => {}, 2000); options.signal.addEventListener('abort', () => { clearTimeout(keep); reject(options.signal.reason); }); }), /tarda demasiado/],
  ]) {
    const {client} = await setup(t, fail);
    await assert.rejects(client.search('byorn'), message);
  }
});

test('crear una playlist no se repite ante un 500', async t => {
  const {client, calls} = await setup(t, () => json({}, 500));
  await assert.rejects(client.createPlaylist('x', [1]), /error 500/);
  assert.equal(calls.api.length, 1);
});

test('limpia la búsqueda pegada y avisa si falta la carpeta', async t => {
  const {client, calls, dir} = await setup(t, () => json({tracks: []}));
  await client.search('  byorn\n\t​génesis & #1 ');
  assert.equal(new URL(calls.api[0].url).searchParams.get('q'), 'byorn génesis & #1');
  await fs.rm(dir, {recursive: true});
  await assert.rejects(client.search('byorn'), /disco externo/);
});

test('detener la descarga para beatportdl y no sigue con la cola', {timeout: 20000}, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wave-dl-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const dest = path.join(dir, 'out'); await fs.mkdir(dest);
  // beatportdl falso: la primera canción termina, la segunda se queda colgada.
  await fs.writeFile(path.join(dir, 'beatportdl'), `#!/bin/sh\ncase "$1" in */1) touch "${dest}/uno.mp3";; *) echo $$ > "${dir}/pid"; echo colgada; exec sleep 60;; esac\n`, {mode: 0o755});
  const urls = [1, 2, 3].map(n => `https://www.beatport.com/track/x/${n}`);
  const child = spawn('python3', [path.join(__dirname, '..', 'harmonic', 'bridge.py'), 'download']);
  const events = []; let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk; const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines) { const event = JSON.parse(line); events.push(event); if (event.line === 'colgada') child.kill('SIGTERM'); }
  });
  child.stdin.end(JSON.stringify({urls, dest, beatportDir: dir}));
  await new Promise(resolve => child.on('close', resolve));
  const done = events.find(e => e.event === 'done');
  assert.deepEqual(done.files.map(f => path.basename(f)), ['uno.mp3']);
  assert.deepEqual(done.errors, []);
  assert.deepEqual(events.filter(e => e.event === 'item').map(e => [e.url, e.ok]), [[urls[0], true]]);
  const pid = Number(await fs.readFile(path.join(dir, 'pid'), 'utf8'));
  assert.throws(() => process.kill(pid, 0), /ESRCH/);
});

// beatportdl falso: apunta cada arranque y, si `session` no está vacía, guarda esa sesión.
const fakeBeatportdl = (dir, session) => fs.writeFile(path.join(dir, 'beatportdl'),
  `#!/bin/sh\necho x >> runs\n${session ? `printf '%s' '${JSON.stringify(session)}' > beatportdl-credentials.json\n` : ''}`, {mode: 0o755});

test('renovación rechazada: beatportdl vuelve a iniciar sesión y la búsqueda sigue', async t => {
  const {client, calls, dir} = await setup(t, ({isToken}) => isToken ? json({error: 'invalid_grant'}, 400) : json({tracks: [TRACK]}), {issued_at: now() - 90000});
  await fakeBeatportdl(dir, {access_token: 'login-access', refresh_token: 'r', expires_in: 36000, issued_at: now()});
  assert.equal((await client.search('byorn')).items.length, 1);
  assert.equal(calls.api[0].options.headers.Authorization, 'Bearer login-access');
});

test('si beatportdl tampoco puede entrar, avisa y no lo reintenta en cada canción', async t => {
  const {client, dir} = await setup(t, () => json({error: 'invalid_grant'}, 400), {issued_at: now() - 90000});
  await fakeBeatportdl(dir, null);
  for (let i = 0; i < 3; i++) await assert.rejects(client.search('byorn'), /ha caducado/);
  assert.equal(await fs.readFile(path.join(dir, 'runs'), 'utf8'), 'x\n');
});
