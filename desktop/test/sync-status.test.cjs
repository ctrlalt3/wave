const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const {describe} = require('../sync-status.cjs');
const {SyncEngine} = require('../sync-engine.cjs');
const {SyncIndex} = require('../sync-folders.cjs');

test('estado visible: prioridad y textos', () => {
  assert.equal(describe({lastSync: 5}).state, 'synced');
  assert.equal(describe({}).state, 'idle');
  assert.equal(describe({running: true, pending: 2}).state, 'syncing');
  assert.equal(describe({pending: 1}).message, '1 cambio pendiente');
  assert.equal(describe({pending: 3}).message, '3 cambios pendientes');
  assert.equal(describe({online: false, pending: 2, running: true}).state, 'offline');
  assert.equal(describe({error: {code: 'network'}}).state, 'offline');
  assert.equal(describe({error: {code: 'auth'}}).state, 'error');
  assert.match(describe({error: {code: 'server'}}).message, /reintenta/);
});

test('push: invalid_op pasa a dead y los conflictos se cuentan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wave-st-'));
  const request = async (url, o = {}) => {
    if (url.startsWith('api/sync/changes')) return new Response(JSON.stringify({changes: [], next: 0, has_more: false}));
    const {ops} = JSON.parse(o.body);
    return new Response(JSON.stringify({results: [{op_id: ops[0].op_id, status: 'conflict', error: 'invalid_op'}, {op_id: ops[1].op_id, status: 'conflict', error: 'stale_client_seq'}, {op_id: ops[2].op_id, status: 'applied', ver: 1, seq: 9}]}));
  };
  const e = await new SyncEngine({dir, request, apply: async () => {}, deviceId: 'd'}).load();
  for (const type of ['x.bad', 'like.set', 'like.set']) await e.enqueue({type, entity_id: 'a', payload: {liked: true}});
  await e.cycle();
  assert.deepEqual(e.status().pending, 0); assert.equal(e.status().dead, 1); assert.equal(e.status().conflicts, 1);
});

test('apply guarda entidades no-track (like, playlist...) y las borra', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wave-st-'));
  const index = await new SyncIndex({dir}).load();
  await index.apply([{seq: 1, entity: 'like', id: 't1', op: 'upsert', data: {liked: true}}, {seq: 2, entity: 'playlist', id: 'p1', op: 'upsert', data: {name: 'A'}}, {seq: 3, entity: 'like', id: 't1', op: 'delete'}]);
  assert.deepEqual(index.data.entities, {like: {}, playlist: {p1: {name: 'A'}}});
  await index.apply([], {resync: true}); assert.deepEqual(index.data.entities, {});
});
