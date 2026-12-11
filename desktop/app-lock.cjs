// Candado al abrir: Touch ID una vez por lanzamiento. Al desbloquear se toca el llavero (safeStorage) en ese
// momento, para que cualquier aviso del sistema salga ahora y no más tarde.
async function unlock({systemPreferences, safeStorage, ask}) {
  // Sin Touch ID (o sin huellas dadas de alta) Electron no ofrece otra autenticación: se deja pasar.
  if (systemPreferences.canPromptTouchID?.()) {
    for (;;) {
      try { await systemPreferences.promptTouchID('desbloquear Wave'); break; }
      catch { if (!(await ask())) return false; }
    }
  }
  preloadKeychain(safeStorage);
  return true;
}
function preloadKeychain(safeStorage) {
  try { if (safeStorage.isEncryptionAvailable()) safeStorage.decryptString(safeStorage.encryptString('wave')); } catch {}
}
module.exports = {unlock, preloadKeychain};
