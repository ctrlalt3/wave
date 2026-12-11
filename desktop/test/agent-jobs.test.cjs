const {test} = require('node:test'); const assert = require('node:assert/strict');
const {createJobSlots} = require('../job-slots.cjs');
const {AGENT_CHANNELS} = require('../agent-channels.cjs');
const {tools, disallowedTools} = require('../mcp/agent-server.cjs');

test('el agente tiene local-all y la nube con su cancelación, y el MCP es coherente', () => {
  for (const c of ['local-all', 'cloud-upload', 'cloud-cancel']) {
    assert.ok(AGENT_CHANNELS.has('wave:' + c), c);
    assert.ok(tools['wave_' + c.replace(/-/g, '_')], c);
  }
  for (const c of ['cloud-download', 'cloud-undo-local']) assert.ok(!AGENT_CHANNELS.has('wave:' + c), c);
  for (const c of ['wave:folder', 'wave:server', 'wave:source']) assert.ok(!AGENT_CHANNELS.has(c), c);
  assert.deepEqual(disallowedTools().filter(n => /local_all|cloud_(upload|download|undo_local|cancel)/.test(n)), []);
});

test('cancelar lo del agente no aborta lo de la persona, y viceversa', () => {
  const jobs = createJobSlots();
  for (const kind of ['scan', 'cloud']) {
    const person = jobs.start(kind);
    const agent = jobs.as('agent', () => jobs.start(kind));
    assert.equal(jobs.as('agent', () => jobs.cancel(kind)), true);
    assert.equal(agent.signal.aborted, true); assert.equal(person.signal.aborted, false);
    const agent2 = jobs.as('agent', () => jobs.start(kind));
    assert.equal(jobs.cancel(kind), true);
    assert.equal(person.signal.aborted, true); assert.equal(agent2.signal.aborted, false);
    agent2.done();
  }
});

test('un trabajo nuevo solo sustituye al anterior del mismo dueño; sin trabajo, cancel da false', async () => {
  const jobs = createJobSlots();
  const p1 = jobs.start('cloud'), a1 = jobs.as('agent', () => jobs.start('cloud'));
  const a2 = await jobs.as('agent', async () => { await null; return jobs.start('cloud'); });
  assert.equal(a1.signal.aborted, true); assert.equal(p1.signal.aborted, false); assert.equal(a2.signal.aborted, false);
  a2.done(); assert.equal(jobs.as('agent', () => jobs.cancel('cloud')), false);
});
