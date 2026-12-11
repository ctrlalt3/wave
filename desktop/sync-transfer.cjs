// Transferencias de archivos del plan de sync (2.6, D11/D12): subida reanudable y deduplicada,
// descarga con Range y conversión opcional con afconvert. Todo lo externo (request, fs, run) se inyecta.
const nodeFs = require('node:fs/promises');
const nodeCrypto = require('node:crypto');
const path = require('node:path');
const {execFile} = require('node:child_process');

const enc = rel => rel.split('/').map(encodeURIComponent).join('/');
const hashFile = file => new Promise((resolve, reject) => { const h = nodeCrypto.createHash('sha256'); require('node:fs').createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex'))); });
async function fail(response, what) { let code = ''; try { code = (await response.json()).error || ''; } catch {} const error = new Error(`${what}: el servidor respondió ${response.status}${code ? ' ' + code : ''}`); error.status = response.status; throw error; }
const json = response => response.json();

// Sube un archivo. Si el hash ya existe en el servidor no transfiere nada; si queda un temporal, reanuda
// desde lo que el servidor ya recibió. Un corte lanza error: el siguiente intento continúa donde quedó.
async function uploadFile({request, file, sha256, size, path: remotePath, fs = nodeFs, onProgress = () => {}}) {
  const start = await request('api/uploads', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sha256, size, path: remotePath})});
  if (!start.ok) await fail(start, 'No se pudo iniciar la subida');
  const info = await json(start);
  if (info.exists) return {id: info.track_id, path: info.path, deduped: true};
  const chunk = Number(info.chunk_size) > 0 ? Number(info.chunk_size) : 4 * 1024 * 1024;
  let offset = Number(info.received) || 0;
  const handle = await fs.open(file, 'r');
  try {
    while (offset < size) {
      const length = Math.min(chunk, size - offset), buffer = Buffer.alloc(length);
      const {bytesRead} = await handle.read(buffer, 0, length, offset);
      if (bytesRead !== length) throw new Error('El archivo cambió mientras se subía.');
      const response = await request(`api/uploads/${encodeURIComponent(info.upload_id)}`, {method: 'PATCH', headers: {'Upload-Offset': String(offset), 'Content-Type': 'application/octet-stream'}, body: buffer});
      if (response.status === 409) { const body = await json(response).catch(() => ({})); if (!Number.isFinite(body.received)) await fail(response, 'Subida desalineada'); offset = body.received; continue; }
      if (!response.ok) await fail(response, 'No se pudo subir el trozo');
      const body = await json(response); offset = Number.isFinite(body.received) ? body.received : offset + length; onProgress(offset, size);
    }
  } finally { await handle.close(); }
  const commit = await request(`api/uploads/${encodeURIComponent(info.upload_id)}/commit`, {method: 'POST'});
  if (!commit.ok) await fail(commit, 'No se pudo cerrar la subida');
  const done = await json(commit);
  return {id: done.track_id, path: done.path, deduped: false};
}

// Descarga /api/blob/<sha> a `dest`. Deja `.<nombre>.wavepart` (oculto, el escáner lo ignora); si existe, pide
// el resto con Range. Verifica el SHA-256 antes de colocar el archivo.
async function downloadBlob({request, sha256, dest, size, fs = nodeFs, onProgress = () => {}}) {
  await fs.mkdir(path.dirname(dest), {recursive: true});
  const part = path.join(path.dirname(dest), '.' + path.basename(dest) + '.wavepart');
  let have = 0; try { have = (await fs.stat(part)).size; } catch {}
  let verified = false;
  if (have > 0 && size && have >= size) verified = true;
  if (!verified) {
    const response = await request(`api/blob/${sha256}`, {method: 'GET', headers: have ? {Range: `bytes=${have}-`} : {}});
    if (response.status === 416) { verified = true; }
    else {
      if (response.status !== 200 && response.status !== 206) await fail(response, 'No se pudo descargar');
      const append = response.status === 206 && have > 0;
      const handle = await fs.open(part, append ? 'a' : 'w'); let got = append ? have : 0;
      try { const reader = response.body.getReader(); for (;;) { const {done, value} = await reader.read(); if (done) break; await handle.write(value); got += value.length; onProgress(got, size || 0); } }
      finally { await handle.close(); }
    }
  }
  if (await hashFile(part) !== sha256) { await fs.rm(part, {force: true}); throw new Error('La descarga llegó dañada y se descartó.'); }
  await fs.rename(part, dest); return dest;
}

// Conversión opcional al subir. Solo audio sin compresión (WAV/AIFF) pasa a ALAC (sin pérdida) o AAC. FLAC,
// MP3, M4A, etc. suben tal cual: nunca se reconvierten.
const CONVERTIBLE = new Set(['.wav', '.aif', '.aiff']);
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, error => error ? reject(error) : resolve()));
async function convertForUpload(file, remotePath, {mode, tmpDir, exec = run, fs = nodeFs, platform = process.platform} = {}) {
  if (!['alac', 'aac'].includes(mode) || platform !== 'darwin' || !CONVERTIBLE.has(path.extname(file).toLowerCase())) return null;
  await fs.mkdir(tmpDir, {recursive: true});
  const out = path.join(tmpDir, nodeCrypto.randomUUID() + '.m4a');
  await exec('afconvert', mode === 'alac' ? ['-f', 'm4af', '-d', 'alac', file, out] : ['-f', 'm4af', '-d', 'aac', '-b', '256000', file, out]);
  const info = await fs.stat(out);
  return {file: out, size: info.size, sha256: await hashFile(out), path: remotePath.replace(/\.[^./]+$/, '') + '.m4a', temp: true};
}

// Ejecuta las descargas y subidas de un plan (no destructivas). Un fallo no detiene el resto.
async function runTransfers(plan, {root, request, convert = 'off', tmpDir, sources = {}, fs = nodeFs, exec, onItem = () => {}}) {
  const done = {downloaded: [], uploaded: [], deduped: [], converted: [], failed: []};
  const converted = new Set(Object.values(sources));
  const inside = file => !path.relative(root, file).startsWith('..') && !path.isAbsolute(path.relative(root, file));
  for (const item of plan.download || []) {
    if (converted.has(item.id)) continue; // es la versión convertida de algo que ya tenemos
    try {
      const dest = path.join(root, ...item.path.split('/')); if (!inside(dest)) throw new Error('Fuera de la biblioteca.');
      await downloadBlob({request, sha256: item.hash, dest, size: item.size, fs}); done.downloaded.push(item); onItem('download', item);
    } catch (error) { done.failed.push({id: item.id, path: item.path, error: error.message}); }
  }
  for (const item of plan.upload || []) {
    if (sources[item.hash]) continue; // ya se subió convertido
    let temp = null;
    try {
      const source = path.join(root, ...item.path.split('/')); if (!inside(source)) throw new Error('Fuera de la biblioteca.');
      const conv = await convertForUpload(source, item.path, {mode: convert, tmpDir, exec, fs}); temp = conv?.temp ? conv.file : null;
      const send = conv || {file: source, size: (await fs.stat(source)).size, sha256: item.hash, path: item.path};
      const result = await uploadFile({request, file: send.file, sha256: send.sha256, size: send.size, path: send.path, fs});
      if (conv) done.converted.push({...item, sourceHash: item.hash, id: send.sha256}); else done.uploaded.push(item);
      if (result.deduped) done.deduped.push(item.id); onItem('upload', item);
    } catch (error) { done.failed.push({id: item.id, path: item.path, error: error.message}); }
    finally { if (temp) await fs.rm(temp, {force: true}); }
  }
  return done;
}

module.exports = {uploadFile, downloadBlob, convertForUpload, runTransfers, hashFile};
