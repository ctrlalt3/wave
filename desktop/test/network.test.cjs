const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Readable, Writable} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {idleWatch} = require('../cloud-client.cjs');
const {ServerLibrary} = require('../server-client.cjs');

test('una transferencia sin datos se aborta por inactividad', async () => {
  const idle = idleWatch(50);
  const silent = new Readable({read() {}}); // nunca envía datos
  await assert.rejects(pipeline(silent, idle.tap, new Writable({write(_c, _e, d) { d(); }}), {signal: idle.signal}), /sin datos|aborted/i);
});

test('una transferencia con datos continuos no se aborta', async () => {
  const idle = idleWatch(80); let n = 0;
  const source = new Readable({read() { setTimeout(() => this.push(n++ < 6 ? Buffer.from('x') : null), 30); }});
  await pipeline(source, idle.tap, new Writable({write(_c, _e, d) { d(); }}), {signal: idle.signal});
  idle.stop(); assert.equal(n, 7);
});

test('cancelar desde fuera aborta la transferencia', async () => {
  const parent = new AbortController(); const idle = idleWatch(10000, parent.signal);
  setTimeout(() => parent.abort(), 20);
  await assert.rejects(pipeline(new Readable({read() {}}), idle.tap, new Writable({write(_c, _e, d) { d(); }}), {signal: idle.signal}));
  idle.stop();
});

test('las peticiones de biblioteca usan un límite de tiempo', async () => {
  let seen;
  const server = new ServerLibrary('https://wave.example/', (_url, options) => { seen = options.signal; return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason))); });
  const pending = server.request('api/folders');
  assert.ok(seen instanceof AbortSignal);
  pending.catch(() => {}); // el límite real es 25 s; aquí solo se comprueba que existe la señal
});
