// Una huella por lanzamiento antes de tocar el llavero (safeStorage). Lo descifrado se queda en memoria:
// en la sesión no se vuelve a pedir nada. Sin Touch ID, se comporta como siempre.
function guardSafeStorage({safeStorage, systemPreferences}) {
  let state = 'pending'; // pending | open | denied
  const cache = new Map();
  const touch = systemPreferences && typeof systemPreferences.canPromptTouchID === 'function' && systemPreferences.canPromptTouchID();
  return {
    isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: text => safeStorage.encryptString(text),
    decryptString(buffer) {
      if (state === 'denied' || (state === 'pending' && touch)) throw new Error('Desbloqueo con huella pendiente.');
      const key = Buffer.from(buffer).toString('base64');
      if (!cache.has(key)) cache.set(key, safeStorage.decryptString(buffer));
      return cache.get(key);
    },
    async unlock(reason = 'Desbloquear Wave') {
      if (state !== 'pending') return state === 'open';
      if (!touch) { state = 'open'; return true; }
      try { await systemPreferences.promptTouchID(reason); state = 'open'; } catch { state = 'denied'; }
      return state === 'open';
    },
  };
}
module.exports = {guardSafeStorage};
