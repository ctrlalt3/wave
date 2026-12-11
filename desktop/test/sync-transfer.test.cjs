const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const crypto = require('node:crypto');
const {uploadFile, downloadBlob, convertForUpload, runTransfers} = require('../sync-transfer.cjs');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wave-tr-'));
const reply = (status, body, headers = {}) => new Response(body === undefined ? null : (Buffer.isBuffer(body) ? body : JSON.stringify(body)), {status, headers});

// Servidor simulado del contrato de 1.11: uploads por trozos con Upload-Offset, dedupe y blob con Range.
function fakeServer({blobs = {}, dropAfter = Infinity} = {}) {
  const state = {uploads: {}, tracks: {}, patches: 0, posts: 0, ranges: []}; let drop = dropAfter;
  const request = async (url, o = {}) => {
    const m = o.method || 'GET';
    if (url === 'api/uploads' && m === 'POST') {
      state.posts++; const b = JSON.parse(o.body);
      if (state.tracks[b.sha256]) return reply(200, {exists: true, track_id: b.sha256, path: b.path});
      const id = Object.keys(state.uploads).find(k => state.uploads[k].sha256 === b.sha256) || 'u' + Object.keys(state.uploads).length;
      const up = state.uploads[id] ||= {...b, chunks: []};
      return reply(up.chunks.length ? 200 : 201, {upload_id: id, chunk_size: 4, received: Buffer.concat(up.chunks).length, path: b.path});
    }
    let r; if ((r = url.match(/^api\/uploads\/(\w+)$/)) && m === 'PATCH') {
      if (--drop < 0) throw new Error('corte de red');
      state.patches++; const up = state.uploads[r[1]], have = Buffer.concat(up.chunks).length, off = Number(o.headers['Upload-Offset']);
      if (off !== have) return reply(409, {error: 'offset_mismatch', received: have});
      up.chunks.push(Buffer.from(o.body)); return reply(200, {received: have + o.body.length});
    }
    if ((r = url.match(/^api\/uploads\/(\w+)\/commit$/))) {
      const up = state.uploads[r[1]], data = Buffer.concat(up.chunks);
      if (data.length < up.size) return reply(409, {error: 'incomplete'}); if (sha(data) !== up.sha256) return reply(422, {error: 'hash_mismatch'});
      state.tracks[up.sha256] = data; return reply(201, {track_id: up.sha256, path: up.path});
    }
    if ((r = url.match(/^api\/blob\/(\w+)$/))) {
      const data = blobs[r[1]]; if (!data) return reply(404, {error: 'not_found'});
      const range = o.headers?.Range; state.ranges.push(range || null);
      if (range) { const from = Number(range.match(/bytes=(\d+)-/)[1]); if (from >= data.length) return reply(416, {}); return reply(206, data.subarray(from)); }
      return reply(200, data);
    }
    return reply(404, {});
  };
  return {request, state};
}

test('subida interrumpida y reanudada: el segundo intento sigue donde quedó y el hash cuadra', async () => {
  const dir = tmp(), data = crypto.randomBytes(23), file = path.join(dir, 'a.wav'); fs.writeFileSync(file, data);
  const srv = fakeServer({dropAfter: 2}); const args = {request: srv.request, file, sha256: sha(data), size: data.length, path: 'R/a.wav'};
  await assert.rejects(uploadFile(args), /corte de red/);
  assert.equal(Buffer.concat(Object.values(srv.state.uploads)[0].chunks).length, 8); // 2 trozos de 4 B llegaron
  const before = srv.state.patches; 
  const resumed = fakeServer(); resumed.state.uploads = srv.state.uploads; // mismo servidor, ya sin cortes
  const done = await uploadFile({...args, request: resumed.request});
  assert.equal(done.deduped, false); assert.deepEqual(srv.state.tracks, {}); assert.deepEqual(resumed.state.tracks[sha(data)], data);
  assert.equal(resumed.state.patches, Math.ceil((23 - 8) / 4)); assert.equal(before, 2); // no reenvió lo ya recibido
});

test('un 409 de offset reorienta la subida al offset del servidor', async () => {
  const dir = tmp(), data = crypto.randomBytes(10), file = path.join(dir, 'a.mp3'); fs.writeFileSync(file, data);
  const srv = fakeServer(); const first = srv.request; let skewed = false;
  const request = async (u, o) => { if (!skewed && o?.method === 'PATCH') { skewed = true; const up = Object.values(srv.state.uploads)[0]; up.chunks.push(data.subarray(0, 4)); } return first(u, o); };
  await uploadFile({request, file, sha256: sha(data), size: 10, path: 'a.mp3'}); assert.deepEqual(srv.state.tracks[sha(data)], data);
});

test('subida deduplicada: si el servidor ya tiene el hash no se envía ningún trozo', async () => {
  const dir = tmp(), data = Buffer.from('hola mundo'), file = path.join(dir, 'a.mp3'); fs.writeFileSync(file, data);
  const srv = fakeServer(); srv.state.tracks[sha(data)] = data;
  const r = await uploadFile({request: srv.request, file, sha256: sha(data), size: data.length, path: 'a.mp3'});
  assert.equal(r.deduped, true); assert.equal(srv.state.patches, 0);
});

test('FLAC no se reconvierte; WAV sí, solo con la opción y con afconvert', async () => {
  const dir = tmp(), calls = []; const exec = async (cmd, args) => { calls.push([cmd, ...args]); fs.writeFileSync(args[args.length - 1], 'm4a!'); };
  const flac = path.join(dir, 'a.flac'), wav = path.join(dir, 'b.wav'); fs.writeFileSync(flac, 'flac'); fs.writeFileSync(wav, 'wav');
  assert.equal(await convertForUpload(flac, 'R/a.flac', {mode: 'alac', tmpDir: dir, exec, platform: 'darwin'}), null);
  assert.equal(await convertForUpload(wav, 'R/b.wav', {mode: 'off', tmpDir: dir, exec, platform: 'darwin'}), null); assert.equal(calls.length, 0);
  const c = await convertForUpload(wav, 'R/b.wav', {mode: 'alac', tmpDir: dir, exec, platform: 'darwin'});
  assert.equal(c.path, 'R/b.m4a'); assert.equal(calls[0][0], 'afconvert'); assert.ok(calls[0].includes('alac')); assert.equal(c.sha256, sha('m4a!'));
  // runTransfers: el FLAC sube tal cual (mismo hash), el WAV sube convertido y no se vuelve a convertir
  const srv = fakeServer(); const plan = {upload: [{id: sha('flac'), path: 'a.flac', hash: sha('flac')}, {id: sha('wav'), path: 'b.wav', hash: sha('wav')}]};
  const done = await runTransfers(plan, {root: dir, request: srv.request, convert: 'alac', tmpDir: path.join(dir, '.t'), exec});
  assert.deepEqual(done.failed, []); assert.ok(srv.state.tracks[sha('flac')]); assert.ok(srv.state.tracks[sha('m4a!')]); assert.equal(calls.length, 2);
  assert.equal(done.converted[0].sourceHash, sha('wav'));
  const again = await runTransfers(plan, {root: dir, request: srv.request, convert: 'alac', tmpDir: path.join(dir, '.t'), exec, sources: {[sha('wav')]: sha('m4a!')}});
  assert.equal(calls.length, 2); assert.equal(again.converted.length, 0);
});

test('descarga con Range reanuda un parcial y verifica el hash', async () => {
  const dir = tmp(), data = crypto.randomBytes(50), h = sha(data), srv = fakeServer({blobs: {[h]: data}});
  const dest = path.join(dir, 'Rock', 'a.mp3'); fs.mkdirSync(path.dirname(dest)); fs.writeFileSync(path.join(dir, 'Rock', '.a.mp3.wavepart'), data.subarray(0, 20));
  await downloadBlob({request: srv.request, sha256: h, dest}); assert.deepEqual(srv.state.ranges, ['bytes=20-']); assert.deepEqual(fs.readFileSync(dest), data);
  assert.deepEqual(fs.readdirSync(path.dirname(dest)), ['a.mp3']);
  const bad = path.join(dir, 'b.mp3'); await assert.rejects(downloadBlob({request: fakeServer({blobs: {[h]: Buffer.from('otra')}}).request, sha256: h, dest: bad}), /dañada/); assert.equal(fs.existsSync(bad), false);
});

test('runTransfers no escribe fuera de la biblioteca y sigue tras un fallo', async () => {
  const dir = tmp(), data = Buffer.from('xyz'), h = sha(data), srv = fakeServer({blobs: {[h]: data}});
  const done = await runTransfers({download: [{id: '1', path: '../fuera.mp3', hash: h}, {id: h, path: 'ok/x.mp3', hash: h}]}, {root: dir, request: srv.request});
  assert.equal(done.failed.length, 1); assert.equal(done.downloaded.length, 1); assert.ok(fs.existsSync(path.join(dir, 'ok', 'x.mp3')));
});
