const {test} = require('node:test'); const assert = require('node:assert/strict');
const {guardSafeStorage} = require('../touch-guard.cjs');
const make = (touch, ok = true) => {
  const calls = {prompt: 0, decrypt: 0};
  const safeStorage = {isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => { calls.decrypt++; return b.toString(); }};
  const systemPreferences = {canPromptTouchID: () => touch, promptTouchID: async () => { calls.prompt++; if (!ok) throw new Error('cancelado'); }};
  return {calls, guard: guardSafeStorage({safeStorage, systemPreferences})};
};

test('con Touch ID: no descifra antes de la huella, pide una vez y cachea', async () => {
  const {calls, guard} = make(true);
  assert.throws(() => guard.decryptString(Buffer.from('a')));
  assert.equal(calls.decrypt, 0);
  assert.equal(await guard.unlock(), true); assert.equal(await guard.unlock(), true);
  assert.equal(calls.prompt, 1);
  assert.equal(guard.decryptString(Buffer.from('a')), 'a'); guard.decryptString(Buffer.from('a'));
  assert.equal(calls.decrypt, 1);
});

test('huella cancelada: el llavero sigue cerrado', async () => {
  const {calls, guard} = make(true, false);
  assert.equal(await guard.unlock(), false);
  assert.throws(() => guard.decryptString(Buffer.from('a')));
  assert.equal(await guard.unlock(), false); assert.equal(calls.prompt, 1);
});

test('sin Touch ID: comportamiento de siempre, sin pedir nada', async () => {
  const {calls, guard} = make(false);
  assert.equal(guard.decryptString(Buffer.from('a')), 'a');
  assert.equal(await guard.unlock(), true); assert.equal(calls.prompt, 0);
});
