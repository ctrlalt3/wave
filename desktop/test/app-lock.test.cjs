const test = require('node:test'); const assert = require('node:assert/strict');
const {unlock} = require('../app-lock.cjs');
const safe = () => { const calls = []; return {calls, isEncryptionAvailable: () => true, encryptString: v => (calls.push('enc'), Buffer.from(v)), decryptString: b => (calls.push('dec'), b.toString())}; };
test('con Touch ID pide una sola vez y toca el llavero después', async () => {
  const order = []; const s = safe();
  const ok = await unlock({systemPreferences: {canPromptTouchID: () => true, promptTouchID: async () => order.push('touch')}, safeStorage: s, ask: async () => assert.fail()});
  assert.equal(ok, true); assert.deepEqual(order, ['touch']); assert.deepEqual(s.calls, ['enc', 'dec']);
});
test('si se cancela, pregunta y reintenta o sale sin tocar el llavero', async () => {
  let n = 0; const s = safe(); const prefs = {canPromptTouchID: () => true, promptTouchID: async () => { n++; throw new Error('cancelado'); }};
  assert.equal(await unlock({systemPreferences: prefs, safeStorage: s, ask: async () => n < 2}), false);
  assert.equal(n, 2); assert.deepEqual(s.calls, []);
});
test('sin Touch ID deja pasar', async () => {
  assert.equal(await unlock({systemPreferences: {canPromptTouchID: () => false}, safeStorage: safe(), ask: async () => false}), true);
});
