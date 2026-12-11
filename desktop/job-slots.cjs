// Controladores de cancelación por dueño (persona o agente): lo que lanza uno nunca aborta lo del otro.
const {AsyncLocalStorage} = require('node:async_hooks');

function createJobSlots() {
  const als = new AsyncLocalStorage(), slots = {person: {}, agent: {}};
  const who = () => als.getStore() || 'person';
  return {
    who,
    as: (owner, fn) => als.run(owner, fn),
    // Aborta el trabajo anterior del mismo dueño y tipo, y registra uno nuevo.
    start(kind) {
      const slot = slots[who()], controller = new AbortController();
      slot[kind]?.abort(); slot[kind] = controller;
      return {signal: controller.signal, done() { if (slot[kind] === controller) slot[kind] = null; }};
    },
    // Cancela solo el trabajo del dueño actual; true si había uno.
    cancel(kind) { const slot = slots[who()], active = Boolean(slot[kind]); slot[kind]?.abort(); return active; },
  };
}

module.exports = {createJobSlots};
