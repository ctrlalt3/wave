const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const {scopedPlan, preview, runPlan, planId, scanLocal, inFolders, SyncIndex} = require('../sync-folders.cjs');
const f = (p, hash, size = 100) => ({path: p, hash, size});

test('nada fuera de las carpetas elegidas se descarga, sube ni borra', () => {
  const server = {a: f('Rock/a.mp3', 'h1'), b: f('Jazz/b.mp3', 'h2'), n: f('Rock/n.mp3', 'h5')};
  const base = {b: f('Jazz/b.mp3', 'h2'), c: f('Jazz/c.mp3', 'h3')}; // c ya no está en el servidor
  const local = {b: f('Jazz/b.mp3', 'h2'), c: f('Jazz/c.mp3', 'h3'), x: f('Pop/x.mp3', 'h4')};
  const {plan} = scopedPlan({server, base, local}, ['Rock']);
  assert.deepEqual(plan.download.map(i => i.id).sort(), ['a', 'n']); // lo de Rock baja
  for (const list of [plan.upload, plan.deleteLocal, plan.deleteRemote]) assert.deepEqual(list, []); // Jazz y Pop intactos
  assert.deepEqual(scopedPlan({server, base, local}, []).plan.download, []); // sin selección no pasa nada
  assert.equal(inFolders('Rockabilly/x.mp3', ['Rock']), false);
});

test('un archivo movido fuera de la selección no se convierte en borrado', () => {
  const base = {a: f('Rock/a.mp3', 'h1')}, local = {a: f('Rock/a.mp3', 'h1')}, server = {a: f('Jazz/a.mp3', 'h1')};
  const {plan} = scopedPlan({server, base, local}, ['Rock']);
  assert.equal(plan.deleteLocal.length + plan.renameLocal.length + plan.download.length, 0);
});

test('la vista previa cuenta y suma el espacio; se ejecuta exactamente ese plan', async () => {
  const server = {}, base = {a: f('R/a', 'h1', 300), b: f('R/b', 'h2', 200)}, local = {a: f('R/a', 'h1', 300), b: f('R/b', 'h2', 200)};
  const states = scopedPlan({server, base, local}, ['R']); const view = preview(states.plan, states);
  assert.equal(view.local.count, 2); assert.equal(view.local.bytes, 500); assert.equal(view.remote.count, 0);
  const calls = []; const act = {deleteLocal: async i => calls.push('L' + i.id), deleteRemote: async i => calls.push('R' + i.id)};
  const done = await runPlan(states.plan, view.planId, act); assert.deepEqual(calls.sort(), ['La', 'Lb']); assert.deepEqual(done.local.sort(), ['a', 'b']);
  const changed = scopedPlan({server, base, local: {a: local.a}}, ['R']); // el estado cambió tras la vista previa
  calls.length = 0; await assert.rejects(runPlan(changed.plan, view.planId, act), /cambió/); assert.deepEqual(calls, []);
  await assert.rejects(runPlan(states.plan, '', act), /cambió/); assert.notEqual(planId(changed.plan), view.planId);
});

test('escaneo local solo mira carpetas elegidas, reusa la caché y el índice persiste', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wave-sf-')); fs.mkdirSync(path.join(root, 'Rock')); fs.mkdirSync(path.join(root, 'Pop'));
  fs.writeFileSync(path.join(root, 'Rock', 'a.mp3'), 'aaa'); fs.writeFileSync(path.join(root, 'Rock', 'n.txt'), 'x'); fs.writeFileSync(path.join(root, 'Pop', 'p.mp3'), 'ppp');
  const first = await scanLocal(root, ['Rock']); assert.deepEqual([...first.local.values()].map(e => e.path), ['Rock/a.mp3']);
  const cache = JSON.parse(JSON.stringify(first.cache)); cache['Rock/a.mp3'].hash = 'cacheado'; // si usa la caché, el hash sale de ahí
  assert.equal([...(await scanLocal(root, ['Rock'], cache)).local.keys()][0], 'cacheado');
  const index = await new SyncIndex({dir: root}).load(); await index.setFolders(['Rock/', 'Rock', '../x']); assert.deepEqual((await new SyncIndex({dir: root}).load()).folders, ['Rock']);
  await index.apply([{entity: 'track', id: 's', op: 'upsert', data: {path: 'Rock/s.mp3', sha256: 'hs', size: 9}}]); assert.equal(index.data.server.s.size, 9);
  await index.apply([{entity: 'track', id: 's', op: 'delete'}]); assert.deepEqual(index.data.server, {});
});
