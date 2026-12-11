const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const crypto = require('node:crypto');
const S = require('../sync-sessions.cjs');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wave-ses-'));
const reply = (status, body) => new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body), {status});
const write = (root, rel, data) => { fs.mkdirSync(path.dirname(path.join(root, rel)), {recursive: true}); fs.writeFileSync(path.join(root, rel), data); };
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const pick = (session, srv) => S.choose([session], [...srv.files.keys()]); // el usuario elige todo
const list = root => fs.readdirSync(root, {recursive: true, withFileTypes: true}).filter(e => e.isFile() && !e.name.startsWith('.')).map(e => path.relative(root, path.join(e.parentPath, e.name)).normalize('NFC')).sort();

// Servidor simulado: ruta -> contenido, con el sufijo de dispositivo cuando el nombre ya está ocupado.
function fakeServer(initial = {}) {
  const files = new Map(Object.entries(initial).map(([k, v]) => [k, Buffer.from(v)])), uploads = {}, moves = [];
  const store = (wanted, data) => {
    let dest = wanted; const ext = path.posix.extname(wanted);
    if (files.has(dest) && sha(files.get(dest)) !== sha(data)) dest = `${wanted.slice(0, -ext.length)} (Servidor)${ext}`;
    files.set(dest, data); return dest;
  };
  const request = async (url, o = {}) => {
    let m;
    if (url === 'api/uploads') { const b = JSON.parse(o.body); const have = [...files.values()].find(d => sha(d) === b.sha256);
      if (have) return reply(200, {exists: true, track_id: b.sha256, path: store(b.path, have)});
      const id = 'u' + Object.keys(uploads).length; uploads[id] = {...b, data: Buffer.alloc(0)}; return reply(201, {upload_id: id, chunk_size: 1024, received: 0}); }
    if ((m = url.match(/^api\/uploads\/(\w+)$/))) { const u = uploads[m[1]]; u.data = Buffer.concat([u.data, Buffer.from(o.body)]); return reply(200, {received: u.data.length}); }
    if ((m = url.match(/^api\/uploads\/(\w+)\/commit$/))) { const u = uploads[m[1]]; return reply(201, {track_id: u.sha256, path: store(u.path, u.data)}); }
    if ((m = url.match(/^api\/blob\/(\w+)$/))) { const data = [...files.values()].find(d => sha(d) === m[1]); return data ? reply(200, data) : reply(404, {}); }
    return reply(404, {});
  };
  const tracks = () => { const out = {}; for (const [p, d] of files) { const t = out[sha(d)] ||= {hash: sha(d), size: d.length, path: p, aliases: []}; t.aliases.push(p); } return out; };
  const moveRemote = async (hash, from, to) => { moves.push([from, to]); files.set(to, files.get(from)); files.delete(from); };
  const sync = (session, extra = {}) => S.syncSession(session, {tracks: tracks(), request, moveRemote, settle: 0, ...extra});
  const deletions = async session => S.deletions(session, await S.compare(session, tracks(), {settle: 0}));
  return {files, moves, tracks, sync, deletions, request, text: p => files.get(p)?.toString()};
}
async function session(name = '00sesion', sessions = []) { const dir = path.join(tmp(), name); fs.mkdirSync(dir); return S.addSession(sessions, dir); }

test('sube con las subcarpetas y los nombres tal cual, en NFC', async () => {
  const s = await session(), srv = fakeServer();
  const nfd = 'dark/Café Ñandú.mp3'.normalize('NFD');
  write(s.path, 'hard/vocal/K Ø Z L Ø V - Track #1 (100%).mp3', 'uno');
  write(s.path, nfd, 'dos'); write(s.path, 'suelta.flac', 'tres'); write(s.path, '._oculto.mp3', 'x'); write(s.path, 'notas.txt', 'x');
  const done = await srv.sync(s);
  assert.deepEqual(done.failed, []);
  assert.deepEqual([...srv.files.keys()].sort(), ['sesion/00sesion/dark/Café Ñandú.mp3', 'sesion/00sesion/hard/vocal/K Ø Z L Ø V - Track #1 (100%).mp3', 'sesion/00sesion/suelta.flac'].map(p => p.normalize('NFC')));
  const again = await srv.sync(s); // segunda pasada: nada que hacer, nada que borrar
  assert.deepEqual([again.uploaded, again.downloaded, again.deleteLocal, again.deleteRemote], [[], [], [], []]);
});

test('admite varias carpetas, con nombres distintos en el servidor y sin solaparse', async () => {
  const sessions = [], srv = fakeServer(), a = await session('00sesion', sessions), b = await session('00sesion', sessions);
  assert.deepEqual(sessions.map(s => s.name), ['00sesion', '00sesion 2']);
  write(a.path, 'a.mp3', 'a'); write(b.path, 'b.mp3', 'b'); await srv.sync(a); await srv.sync(b);
  assert.deepEqual([...srv.files.keys()].sort(), ['sesion/00sesion 2/b.mp3', 'sesion/00sesion/a.mp3']);
  fs.mkdirSync(path.join(a.path, 'sub'));
  await assert.rejects(S.addSession(sessions, path.join(a.path, 'sub')), /dentro de/);
  assert.equal(await S.addSession(sessions, a.path), a); assert.equal(sessions.length, 2);
});

test('lo añadido en el servidor o el iPhone solo baja cuando se elige', async () => {
  const s = await session(), srv = fakeServer({'sesion/00sesion/dark/vocal/iphone.mp3': 'desde iOS', 'sesion/00sesion/otra.mp3': 'sin elegir', 'sesion/otra/no.mp3': 'x', 'Rock/no.mp3': 'y'});
  write(s.path, 'dark/local.mp3', 'local');
  const first = await srv.sync(s);
  assert.deepEqual([first.downloaded, first.uploaded, first.deleteRemote], [[], ['sesion/00sesion/dark/local.mp3'], []]);
  assert.equal(S.choose([s], ['sesion/00sesion/dark/vocal/iphone.mp3', 'sesion/otra/no.mp3']), 1);
  const done = await srv.sync(s);
  assert.deepEqual(s.wanted, {});
  assert.deepEqual(done.downloaded, ['sesion/00sesion/dark/vocal/iphone.mp3']);
  assert.deepEqual(list(s.path), ['dark/local.mp3', 'dark/vocal/iphone.mp3']);
  assert.equal(read(s.path, 'dark/vocal/iphone.mp3'), 'desde iOS');
});

test('reutiliza una carpeta del disco aunque su nombre esté en NFD o con otras mayúsculas', async () => {
  const s = await session(); fs.mkdirSync(path.join(s.path, 'Música'.normalize('NFD')));
  const srv = fakeServer({'sesion/00sesion/música/nueva.mp3': 'n'});
  pick(s, srv); await srv.sync(s);
  assert.equal(fs.readdirSync(s.path).filter(n => !n.startsWith('.')).length, 1);
  const next = await srv.sync(s); assert.deepEqual([next.uploaded, next.deleteRemote], [[], []]);
});

test('mismo nombre y distinto contenido: se conservan los dos en ambos lados', async () => {
  const s = await session(), srv = fakeServer({'sesion/00sesion/hard/tema.mp3': 'del iPhone'});
  write(s.path, 'hard/tema.mp3', 'del Mac');
  assert.deepEqual((await srv.sync(s)).failed, []);
  assert.deepEqual(list(s.path), ['hard/tema (Mac).mp3']); // el del Mac sube; el otro espera a que lo elijan
  S.choose([s], ['sesion/00sesion/hard/tema.mp3']); await srv.sync(s);
  assert.deepEqual(list(s.path), ['hard/tema (Mac).mp3', 'hard/tema.mp3']);
  assert.equal(read(s.path, 'hard/tema.mp3'), 'del iPhone'); assert.equal(read(s.path, 'hard/tema (Mac).mp3'), 'del Mac');
  assert.equal(srv.text('sesion/00sesion/hard/tema.mp3'), 'del iPhone'); assert.equal(srv.text('sesion/00sesion/hard/tema (Mac).mp3'), 'del Mac');
});

test('si el servidor pone sufijo al subir, el Mac adopta ese nombre y baja el otro', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 't.mp3', 'mío');
  const stale = {}; // índice atrasado: aún no sabe que el nombre está ocupado
  srv.files.set('sesion/00sesion/t.mp3', Buffer.from('ajeno'));
  await srv.sync(s, {tracks: stale});
  assert.deepEqual(list(s.path), ['t (Servidor).mp3']);
  pick(s, srv); await srv.sync(s);
  assert.deepEqual(list(s.path), ['t (Servidor).mp3', 't.mp3']); assert.equal(read(s.path, 't.mp3'), 'ajeno');
});

test('un archivo modificado en el Mac conserva su nombre y la versión anterior no se pierde', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 't.mp3', 'v1'); await srv.sync(s);
  write(s.path, 't.mp3', 'v2 etiquetada'); await srv.sync(s); await srv.sync(s);
  assert.equal(srv.text('sesion/00sesion/t.mp3'), 'v2 etiquetada'); assert.equal(srv.text('sesion/00sesion/t (anterior).mp3'), 'v1');
  assert.deepEqual(list(s.path), ['t.mp3']); assert.equal(read(s.path, 't.mp3'), 'v2 etiquetada');
});

test('dos copias de la misma canción en subcarpetas distintas siguen siendo dos', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'a/x.mp3', 'igual'); write(s.path, 'b/x.mp3', 'igual');
  await srv.sync(s);
  assert.equal(srv.files.size, 2);
  fs.rmSync(path.join(s.path, 'a/x.mp3'));
  assert.deepEqual((await srv.deletions(s)).deleteRemote.map(i => i.path), ['sesion/00sesion/a/x.mp3']);
});

test('borrar en el Mac no borra en el servidor hasta confirmar, y solo esa ruta', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'a.mp3', 'a'); write(s.path, 'b.mp3', 'b'); await srv.sync(s);
  fs.rmSync(path.join(s.path, 'a.mp3'));
  for (let i = 0; i < 2; i++) { const done = await srv.sync(s); assert.deepEqual(done.deleteRemote.map(d => d.path), ['sesion/00sesion/a.mp3']); assert.deepEqual(done.downloaded, []); }
  assert.equal(srv.files.size, 2); assert.deepEqual(list(s.path), ['b.mp3']);
  const [item] = (await srv.deletions(s)).deleteRemote, ops = [];
  await S.deleteFromServer(s, item, async op => ops.push(op));
  assert.deepEqual(ops, [{type: 'track.path.delete', entity_id: sha(Buffer.from('a')), payload: {path: 'sesion/00sesion/a.mp3'}}]);
  const waiting = await srv.sync(s); // el servidor aún no lo ha aplicado: ni vuelve a bajar ni se pregunta otra vez
  assert.deepEqual([waiting.downloaded, waiting.deleteRemote], [[], []]);
  srv.files.delete('sesion/00sesion/a.mp3'); await srv.sync(s);
  assert.deepEqual(s.deleting, {}); assert.deepEqual(list(s.path), ['b.mp3']);
});

test('borrar en el servidor no borra en el Mac hasta confirmar', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'a.mp3', 'a'); await srv.sync(s);
  srv.files.clear();
  const done = await srv.sync(s);
  assert.deepEqual(done.deleteLocal.map(d => d.path), ['sesion/00sesion/a.mp3']); assert.deepEqual(done.uploaded, []);
  assert.deepEqual(list(s.path), ['a.mp3']);
  const trashed = [];
  await S.deleteFromMac(s, done.deleteLocal[0], async file => { trashed.push(file); fs.rmSync(file); });
  assert.deepEqual(trashed, [path.join(s.path, 'a.mp3')]);
  assert.deepEqual((await srv.sync(s)).deleteLocal, []);
});

test('no borra del Mac un archivo que cambió después de la vista previa', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'a.mp3', 'a'); await srv.sync(s); srv.files.clear();
  const [item] = (await srv.deletions(s)).deleteLocal; write(s.path, 'a.mp3', 'otra cosa');
  await assert.rejects(S.deleteFromMac(s, item, async () => assert.fail('no debe borrar')), /Cambió/);
});

for (const [name, unplug] of [
  ['la ruta no existe', s => fs.renameSync(s.path, s.path + '.fuera')],
  ['queda una carpeta vacía en su sitio', s => { fs.renameSync(s.path, s.path + '.fuera'); fs.mkdirSync(s.path); }],
]) test(`disco desconectado (${name}): en pausa y cero borrados`, async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'hard/a.mp3', 'a'); write(s.path, 'b.mp3', 'b'); await srv.sync(s);
  const before = JSON.stringify([s.base, s.deleting]);
  unplug(s); srv.files.set('sesion/00sesion/nueva.mp3', Buffer.from('n')); pick(s, {files: new Map([['sesion/00sesion/nueva.mp3']])});
  assert.equal(await S.isAvailable(s), false);
  await assert.rejects(srv.sync(s, {moveRemote: async () => assert.fail()}), {code: 'unavailable'});
  await assert.rejects(srv.deletions(s), {code: 'unavailable'});
  assert.equal(srv.files.size, 3); assert.equal(JSON.stringify([s.base, s.deleting]), before);
  assert.deepEqual(fs.existsSync(s.path) ? fs.readdirSync(s.path) : [], []); // tampoco descarga en el hueco
  fs.rmSync(s.path, {recursive: true, force: true}); fs.renameSync(s.path + '.fuera', s.path); // vuelve el disco
  const done = await srv.sync(s);
  assert.deepEqual([done.deleteLocal, done.deleteRemote, done.downloaded], [[], [], ['sesion/00sesion/nueva.mp3']]);
});

test('una subcarpeta que no se puede leer pausa la carpeta entera en vez de parecer borrada', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'a/x.mp3', 'x'); await srv.sync(s);
  const broken = {...require('node:fs/promises')}; const readdir = broken.readdir;
  broken.readdir = async (dir, o) => { if (dir.endsWith('/a')) throw Object.assign(new Error('EIO'), {code: 'EIO'}); return readdir(dir, o); };
  await assert.rejects(srv.sync(s, {fs: broken}), {code: 'unavailable'});
});

test('un archivo que se está copiando se deja para después', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'a.mp3', 'a medias');
  const done = await srv.sync(s, {settle: 60000});
  assert.deepEqual(done.uploaded, []); assert.equal(srv.files.size, 0);
});

test('una versión nueva en el servidor no toca el Mac hasta elegirla', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 't.mp3', 'v1'); await srv.sync(s);
  srv.files.set('sesion/00sesion/t.mp3', Buffer.from('v2'));
  const view = () => S.annotate([{path: 'sesion/00sesion/t.mp3', sha256: sha(Buffer.from('v2'))}], [s], new Map([[s.id, new Set(['t.mp3'])]]))[0].status;
  await srv.sync(s);
  assert.deepEqual([list(s.path), read(s.path, 't.mp3'), view()], [['t.mp3'], 'v1', 'changed']);
  pick(s, srv); assert.equal(view(), 'queued'); await srv.sync(s);
  assert.equal(read(s.path, 't.mp3'), 'v2');
});

test('situación de cada canción del servidor respecto al Mac', async () => {
  const s = await session(), srv = fakeServer(); write(s.path, 'aqui.mp3', 'a'); write(s.path, 'borrada.mp3', 'b'); await srv.sync(s);
  fs.rmSync(path.join(s.path, 'borrada.mp3'));
  const files = [['sesion/00sesion/aqui.mp3', 'a'], ['sesion/00sesion/borrada.mp3', 'b'], ['sesion/00sesion/nueva.mp3', 'n'], ['sesion/iphone/x.mp3', 'x']].map(([p, d]) => ({path: p, sha256: sha(Buffer.from(d))}));
  assert.deepEqual(S.annotate(files, [s], new Map([[s.id, new Set(['aqui.mp3'])]])).map(f => f.status), ['here', 'deleted', 'new', 'unlinked']);
  assert.equal(S.annotate(files, [s], new Map())[0].status, 'paused');
});

test('añadir canciones copia sin sobrescribir', async () => {
  const s = await session(), from = tmp(); write(s.path, 'sub/a.mp3', 'ya estaba'); write(from, 'a.mp3', 'otra'); write(from, 'b.mp3', 'b'); write(from, 'notas.txt', 'x');
  const sources = ['a.mp3', 'b.mp3', 'notas.txt'].map(n => path.join(from, n));
  const done = await S.addSongs(s, 'sub', sources);
  assert.deepEqual([done.added, done.failed.map(f => f.name)], [['a 2.mp3', 'b.mp3'], ['notas.txt']]);
  assert.deepEqual([read(s.path, 'sub/a.mp3'), read(s.path, 'sub/a 2.mp3')], ['ya estaba', 'otra']);
  assert.deepEqual((await S.addSongs(s, 'sub', sources.slice(0, 2))).skipped, ['a.mp3', 'b.mp3']);
  await assert.rejects(S.addSongs(s, '../fuera', sources), /Ruta no válida/);
  assert.deepEqual((await S.listLocal(s)).folders, ['sub']);
});

test('informa del avance al leer y al subir', async () => {
  const s = await session(), srv = fakeServer(), seen = []; write(s.path, 'a.mp3', 'a'); write(s.path, 'b.mp3', 'b');
  await srv.sync(s, {onProgress: p => seen.push(`${p.phase} ${p.done}/${p.total}`)});
  assert.deepEqual(seen, ['scan 1/2', 'scan 2/2', 'upload 1/2', 'upload 2/2']);
});
