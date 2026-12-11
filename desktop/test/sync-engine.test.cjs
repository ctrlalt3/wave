const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const {SyncEngine} = require('../sync-engine.cjs');
const {planSync, destructive} = require('../sync-plan.cjs');
const {SyncScheduler} = require('../sync-scheduler.cjs');

const json = (value, status = 200) => new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json'}});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wave-sync-'));

// Servidor simulado según D7/D8: log de cambios con cursor y push idempotente por op_id.
function fakeServer({minSeq = 0} = {}) {
  const s = {log: [], seen: new Map(), pushes: [], failNext: 0, dropResponse: 0, calls: []};
  s.add = (n, extra = {}) => { for (let i = 0; i < n; i++) s.log.push({seq: s.log.length + 1, op: 'upsert', id: 't' + (s.log.length + 1), ...extra}); };
  s.request = async (url, options = {}) => {
    s.calls.push(url);
    if (s.failNext > 0) { s.failNext--; throw new Error('fetch failed'); }
    if (url.startsWith('api/sync/changes')) {
      const q = new URL('http://x/' + url).searchParams, since = Number(q.get('since')), limit = Number(q.get('limit'));
      if (since > 0 && since < minSeq) return json({error: 'resync_required'}, 410);
      const rest = s.log.filter(c => c.seq > since), changes = rest.slice(0, limit);
      return json({changes, next: changes.length ? changes.at(-1).seq : since, has_more: rest.length > limit});
    }
    const body = JSON.parse(options.body); s.pushes.push(body);
    const results = body.ops.map(op => {
      if (!s.seen.has(op.op_id)) s.seen.set(op.op_id, {op_id: op.op_id, status: op.base_ver === 'old' ? 'conflict' : 'applied'});
      return s.seen.get(op.op_id);
    });
    if (s.dropResponse > 0) { s.dropResponse--; throw new Error('connection reset'); } // el servidor aplicó, el cliente no lo supo
    return json({results});
  };
  return s;
}
const engineFor = (dir, server, extra = {}) => { let n = 0; return new SyncEngine({dir, request: server.request, apply: extra.apply || (async () => {}), deviceId: 'mac', uuid: () => 'op-' + (++n), now: () => 1000, ...extra}); };

test('pull pagina, aplica y persiste el cursor', async () => {
  const dir = tmp(), server = fakeServer(); server.add(5); const applied = [];
  const engine = await engineFor(dir, server, {pageLimit: 2, apply: async c => applied.push(...c.map(x => x.seq))}).load();
  await engine.cycle();
  assert.deepEqual(applied, [1, 2, 3, 4, 5]); assert.equal(engine.state.cursor, 5);
  assert.equal((await engineFor(dir, server).load()).state.cursor, 5);
  server.calls.length = 0; await engine.cycle(); assert.equal(server.calls.filter(u => u.includes('changes')).length, 1);
});

test('si aplicar falla el cursor no avanza y se reintenta la página', async () => {
  const dir = tmp(), server = fakeServer(); server.add(3); let fail = true, seen = [];
  const engine = await engineFor(dir, server, {apply: async c => { if (fail) throw new Error('disco lleno'); seen.push(c.length); }}).load();
  await assert.rejects(engine.cycle(), /disco lleno/); assert.equal(engine.state.cursor, 0);
  fail = false; await engine.cycle(); assert.deepEqual(seen, [3]); assert.equal(engine.state.cursor, 3);
});

test('410 provoca carga completa desde 0 marcada como resync', async () => {
  const dir = tmp(), server = fakeServer({minSeq: 4}); server.add(6); const flags = [];
  const engine = await engineFor(dir, server, {apply: async (c, o) => flags.push([c.length, o.resync])}).load();
  engine.state.cursor = 2; await engine.cycle();
  assert.deepEqual(flags, [[6, true]]); assert.equal(engine.state.cursor, 6);
});

test('la cola sobrevive a un reinicio y se envía; el estado se escribe de forma atómica', async () => {
  const dir = tmp(), server = fakeServer();
  const a = await engineFor(dir, server).load();
  await a.enqueue({type: 'like.set', entity_id: 't1', payload: {liked: true}}); await a.enqueue({type: 'hidden.set', entity_id: 't2', payload: {hidden: true}});
  assert.equal(fs.existsSync(a.file + '.tmp'), false);
  const b = await engineFor(dir, server).load(); // "reinicio"
  assert.equal(b.status().pending, 2);
  await b.cycle();
  assert.equal(b.status().pending, 0); assert.equal(server.pushes[0].device_id, 'mac');
  assert.deepEqual(server.pushes[0].ops.map(o => o.client_seq), [1, 2]);
  assert.equal((await engineFor(dir, server).load()).status().pending, 0);
});

test('reenvío: si se pierde la respuesta la operación sigue en cola y el servidor no la reaplica', async () => {
  const dir = tmp(), server = fakeServer(); const engine = await engineFor(dir, server).load();
  await engine.enqueue({type: 'like.set', entity_id: 't1'}); server.dropResponse = 1;
  await assert.rejects(engine.cycle(), /connection reset/); assert.equal(engine.status().pending, 1);
  await engine.cycle(); assert.equal(engine.status().pending, 0);
  assert.equal(server.pushes.length, 2); assert.equal(server.pushes[0].ops[0].op_id, server.pushes[1].ops[0].op_id); assert.equal(server.seen.size, 1);
});

test('sin conexión la cola se conserva; un conflicto se entrega y se descarta de la cola', async () => {
  const dir = tmp(), server = fakeServer(), results = [];
  const engine = await engineFor(dir, server, {onResults: r => results.push(...r)}).load();
  await engine.enqueue({type: 'playlist.rename', entity_id: 'p1', base_ver: 'old'});
  server.failNext = 1; await assert.rejects(engine.cycle(), e => e.code === 'network'); assert.equal(engine.status().pending, 1);
  await engine.cycle(); assert.equal(engine.status().pending, 0); assert.equal(results[0].status, 'conflict');
});

test('lotes: se envían de 100 en 100 y 401 no es reintentable', async () => {
  const dir = tmp(), server = fakeServer(); const engine = await engineFor(dir, server).load();
  for (let i = 0; i < 250; i++) await engine.enqueue({type: 'like.set', entity_id: 't' + i});
  await engine.cycle(); assert.deepEqual(server.pushes.map(p => p.ops.length), [100, 100, 50]);
  const denied = await engineFor(tmp(), {request: async () => json({}, 401)}).load();
  await assert.rejects(denied.cycle(), e => e.code === 'auth' && e.retryable === false);
});

test('un lote rechazado se divide y la operación defectuosa va a dead sin bloquear el resto', async () => {
  const dir = tmp(); const seen = new Map();
  const request = async (url, options = {}) => {
    if (url.startsWith('api/sync/changes')) return json({changes: [], next: 0, has_more: false});
    const body = JSON.parse(options.body); if (body.ops.some(o => o.entity_id === 'bad')) return json({error: 'bad'}, 400);
    return json({results: body.ops.map(o => ({op_id: o.op_id, status: 'applied'}))});
  };
  const engine = await new SyncEngine({dir, request, apply: async () => {}, deviceId: 'mac'}).load();
  for (const id of ['a', 'bad', 'c']) await engine.enqueue({type: 'like.set', entity_id: id});
  await engine.cycle(); assert.equal(engine.status().pending, 0); assert.deepEqual(engine.state.dead.map(o => o.entity_id), ['bad']);
});

// ---- Motor de plan (2.2)
const f = (path, hash) => ({path, hash});
test('plan: añadir en servidor descarga, añadir en local sube, idénticos no hacen nada', () => {
  const p = planSync({server: {a: f('A/1.mp3', 'h1'), c: f('C.mp3', 'h3')}, base: {c: f('C.mp3', 'h3')}, local: {b: f('B.mp3', 'h2'), c: f('C.mp3', 'h3')}});
  assert.deepEqual(p.download.map(x => x.id), ['a']); assert.deepEqual(p.upload.map(x => x.id), ['b']); assert.equal(p.unchanged, 1);
});
test('plan: tombstone con copia intacta borra local; con copia modificada la conserva', () => {
  const base = {a: f('a.mp3', 'h1'), b: f('b.mp3', 'h2')};
  const p = planSync({server: {}, base, local: {a: f('a.mp3', 'h1'), b: f('b.mp3', 'CAMBIADO')}});
  assert.deepEqual(p.deleteLocal.map(x => x.id), ['a']); assert.deepEqual(p.keepModified.map(x => [x.id, x.reason]), [['b', 'deleted-on-server']]);
  assert.deepEqual(Object.keys(destructive(p)), ['deleteLocal', 'deleteRemote']);
});
test('plan: borrado local se propaga como borrado remoto; si el servidor cambió, se descarga', () => {
  const base = {a: f('a.mp3', 'h1'), b: f('b.mp3', 'h2')};
  const p = planSync({server: {a: f('a.mp3', 'h1'), b: f('b.mp3', 'NUEVO')}, base, local: {}});
  assert.deepEqual(p.deleteRemote.map(x => x.id), ['a']); assert.deepEqual(p.download.map(x => x.id), ['b']);
});
test('plan: renombrado en servidor mueve local; en local mueve remoto; en ambos distinto es conflicto', () => {
  const base = {a: f('a.mp3', 'h'), b: f('b.mp3', 'h'), c: f('c.mp3', 'h')};
  const p = planSync({server: {a: f('nuevo/a.mp3', 'h'), b: f('b.mp3', 'h'), c: f('x.mp3', 'h')}, base, local: {a: f('a.mp3', 'h'), b: f('z/b.mp3', 'h'), c: f('y.mp3', 'h')}});
  assert.deepEqual(p.renameLocal, [{id: 'a', from: 'a.mp3', to: 'nuevo/a.mp3'}]); assert.deepEqual(p.renameRemote, [{id: 'b', from: 'b.mp3', to: 'z/b.mp3'}]);
  assert.deepEqual(p.conflicts.map(x => [x.id, x.kind]), [['c', 'both-renamed']]);
});
test('plan: modificado local sube, modificado servidor descarga, ambos modificados conserva y marca', () => {
  const base = {a: f('a', 'h'), b: f('b', 'h'), c: f('c', 'h')};
  const p = planSync({server: {a: f('a', 'h'), b: f('b', 'S'), c: f('c', 'S')}, base, local: {a: f('a', 'L'), b: f('b', 'h'), c: f('c', 'L')}});
  assert.deepEqual(p.upload.map(x => x.id), ['a']); assert.deepEqual(p.download.map(x => x.id), ['b']);
  assert.deepEqual(p.keepModified.map(x => [x.id, x.reason]), [['c', 'both-modified']]); assert.equal(p.conflicts[0].kind, 'both-modified');
});
test('plan: nunca borra ni sobrescribe un archivo con cambios locales', () => {
  const base = {a: f('a', 'h')};
  for (const server of [{}, {a: f('a', 'S')}]) {
    const p = planSync({server, base, local: {a: f('a', 'L')}});
    assert.equal(p.deleteLocal.length, 0); assert.equal(p.download.length, 0);
  }
});

// ---- Disparadores (2.3) con reloj simulado
function fakeClock() {
  let t = 0, id = 0; const timers = new Map();
  return {now: () => t, setTimeout: (fn, ms) => { timers.set(++id, {fn, at: t + ms}); return id; }, clearTimeout: i => timers.delete(i),
    async advance(ms) { const end = t + ms; for (;;) { const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; timers.delete(next[0]); t = next[1].at; next[1].fn(); await new Promise(r => setImmediate(r)); } t = end; }, timers};
}
const mk = (over = {}) => { const clock = fakeClock(), runs = []; const s = new SyncScheduler({clock, random: () => 0.5, run: async () => { runs.push(clock.now()); if (over.fail?.()) throw new Error('x'); }, ...over}); return {clock, runs, s}; };

test('arranque, temporizador de 60 s y foco', async () => {
  const {clock, runs, s} = mk(); s.start(); await clock.advance(0); assert.deepEqual(runs, [0]);
  await clock.advance(60000); assert.deepEqual(runs, [0, 60000]);
  s.focus(); await clock.advance(0); assert.equal(runs.length, 3);
});
test('cambios locales con debounce de 3 s', async () => {
  const {clock, runs, s} = mk(); s.start(); await clock.advance(0);
  s.changed(); await clock.advance(2000); s.changed(); await clock.advance(2000); assert.equal(runs.length, 1);
  await clock.advance(1000); assert.deepEqual(runs, [0, 5000]);
});
test('backoff exponencial con tope de 10 min y vuelta a 60 s tras éxito', async () => {
  let failing = true; const {clock, runs, s} = mk({fail: () => failing}); s.start(); await clock.advance(0);
  const gaps = []; for (let i = 0; i < 6; i++) { const before = runs.length; await clock.advance(700000); gaps.push(runs.length - before); }
  assert.deepEqual(runs.slice(0, 5), [0, 120000, 360000, 840000, 1440000]); // 0, +2min, +4min, +8min, +10min (tope)
  failing = false; await clock.advance(700000); const last = runs.length; await clock.advance(60000); assert.equal(runs.length, last + 1);
});
test('el jitter desplaza la espera dentro de +-20 %', () => {
  const lo = new SyncScheduler({run() {}, random: () => 0}), hi = new SyncScheduler({run() {}, random: () => 1});
  assert.equal(lo.delay(), 48000); assert.equal(hi.delay(), 72000);
  lo.failures = hi.failures = 20; assert.equal(lo.delay(), 480000); assert.equal(hi.delay(), 600000);
});
test('en pausa (sin ventana o sin red) no sincroniza y al volver lo hace al momento', async () => {
  const {clock, runs, s} = mk(); s.start(); await clock.advance(0);
  s.setOnline(false); await clock.advance(300000); assert.equal(runs.length, 1); s.focus(); await clock.advance(0); assert.equal(runs.length, 1);
  s.setOnline(true); await clock.advance(0); assert.equal(runs.length, 2);
  s.setVisible(false); await clock.advance(300000); assert.equal(runs.length, 2); s.setVisible(true); await clock.advance(0); assert.equal(runs.length, 3);
});
test('no hay ejecuciones concurrentes: un disparo durante una ejecución encadena otra', async () => {
  let release, active = 0, max = 0, count = 0; const clock = fakeClock();
  const s = new SyncScheduler({clock, random: () => 0.5, run: () => { count++; active++; max = Math.max(max, active); return new Promise(r => { release = () => { active--; r(); }; }); }});
  s.start(); s.focus(); s.focus(); assert.equal(count, 1); release(); await new Promise(r => setImmediate(r)); assert.equal(count, 2); assert.equal(max, 1); release(); s.stop();
});
