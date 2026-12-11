const {test} = require('node:test'); const assert = require('node:assert/strict');
const {AGENT_CHANNELS, AGENT_MUTATION_CHANNELS, CONFIRM, confirmAgent} = require('../agent-channels.cjs');
const {tools, disallowedTools} = require('../mcp/agent-server.cjs');

test('set-folder, set-server y refresh están expuestos, piden confirmación y difunden el cambio', () => {
  for (const c of ['set-folder', 'set-server', 'refresh']) {
    assert.ok(AGENT_CHANNELS.has('wave:' + c), c);
    assert.ok(AGENT_MUTATION_CHANNELS.has('wave:' + c), c);
    assert.ok(CONFIRM['wave:' + c], c);
    assert.ok(tools['wave_' + c.replace(/-/g, '_')], c);
  }
  assert.deepEqual(disallowedTools().filter(n => /set_folder|set_server|refresh/.test(n)), []);
});

test('credenciales, cuentas, portapapeles, shell y diálogos de archivo siguen bloqueados', () => {
  for (const c of ['folder', 'server', 'source', 'copy', 'paste', 'clipboard-command', 'reveal', 'open-spotify', 'open-volume', 'harmonic-pick', 'tray-remove', 'window-control',
    'spotify-connect', 'beatport-login', 'soundcloud-set', 'enroll']) assert.ok(!AGENT_CHANNELS.has('wave:' + c), c);
  assert.deepEqual(Object.keys(tools).filter(n => /beatport|soundcloud|enroll|clipboard|reveal|spotify_(connect|login)/.test(n)), []);
});

test('sin aprobación de la persona no se ejecuta; con aprobación enseña el texto', async () => {
  const shown = [];
  await assert.rejects(confirmAgent('wave:set-server', ['https://x.test/'], async t => { shown.push(t); return false; }), /no ha aprobado/);
  assert.equal(shown[0].detail, 'https://x.test/');
  await assert.rejects(confirmAgent('wave:set-folder', ['/Music'], async () => false), /no ha aprobado/);
  await confirmAgent('wave:refresh', [], async t => { shown.push(t); return true; });
  assert.equal(shown.length, 2);
});

test('los canales sin entrada en CONFIRM no preguntan', async () => {
  await confirmAgent('wave:like', ['a', true], async () => assert.fail('no debe preguntar'));
});
