// Estado de sincronización que ve la persona (2.7). Función pura: todo llega como argumento.
// Prioridad: error de acceso/servidor > sin conexión > sincronizando > pendientes > al día.
function describe({online = true, running = false, error = null, pending = 0, dead = 0, lastSync = null, conflicts = 0} = {}) {
  const base = {pending, dead, lastSync, conflicts};
  const offline = !online || error?.code === 'network';
  if (error && !offline) {
    const message = error.code === 'auth' ? 'Este Mac no tiene acceso. Vuelve a darlo de alta en Ajustes.' : 'No se pudo sincronizar. Wave lo reintenta solo.';
    return {...base, state: 'error', message};
  }
  if (offline) return {...base, state: 'offline', message: pending ? `Sin conexión. ${pending} ${pending === 1 ? 'cambio espera' : 'cambios esperan'} para subir.` : 'Sin conexión. Se sincroniza al volver.'};
  if (running) return {...base, state: 'syncing', message: 'Sincronizando…'};
  if (pending) return {...base, state: 'pending', message: `${pending} ${pending === 1 ? 'cambio pendiente' : 'cambios pendientes'}`};
  return {...base, state: lastSync ? 'synced' : 'idle', message: lastSync ? 'Al día' : 'Aún no se ha sincronizado'};
}
module.exports = {describe};
