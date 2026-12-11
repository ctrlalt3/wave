// Fuente única de los canales IPC que el agente puede invocar. Todo lo que no está aquí queda bloqueado en handle().
// local-all y cloud-*: el agente tiene sus propios controladores de cancelación (job-slots.cjs), separados de la persona.
// Configuración no sensible (set-folder, set-server, refresh): excepción consciente a «no cambiar root/server ni escanear».
// El agente no abre ningún diálogo: lo muestra main sobre la ventana de la persona (confirmAgent) y sin su aprobación no se ejecuta.
// Bloqueados por regla: diálogos de archivo (folder, harmonic-pick, pickers), shell (reveal, open-spotify, open-volume),
// portapapeles (clipboard-command, copy, paste), ventana/bandeja (window-control, tray-remove) y todo lo de cuentas y
// credenciales (Spotify, Beatport, SoundCloud, enroll, tokens): el agente nunca los toca, ni con confirmación.
const AGENT_READ = ['state', 'volumes', 'artwork', 'waveform-audio', 'server-folders', 'server-tracks', 'edit-state', 'likes', 'cloud-history', 'spotify-status', 'spotify-search', 'local-all', 'cloud-cancel',
  'local-folder', 'sources', 'source-changes', 'track-wave', 'sync-preview', 'session-list', 'session-history'];
const AGENT_MUTATIONS = ['set-folder', 'set-server', 'refresh', 'like', 'played', 'relocate', 'cloud-upload', 'cloud-download', 'cloud-undo-local', 'cloud-undo',
  'move', 'session-add-songs', 'sync-now', 'harmonic-edit', 'harmonic-analyze'];
const AGENT_CHANNELS = new Set([...AGENT_READ, ...AGENT_MUTATIONS].map((name) => 'wave:' + name));
const AGENT_MUTATION_CHANNELS = new Set([...AGENT_MUTATIONS].map((name) => 'wave:' + name));


// Texto que se enseña a la persona antes de ejecutar; sin entrada aquí, el canal no pide confirmación.
const CONFIRM = {
  'wave:set-folder': ([folder]) => ({ message: 'El agente quiere cambiar tu carpeta de música', detail: String(folder) }),
  'wave:set-server': ([url]) => ({ message: 'El agente quiere cambiar el servidor de Wave', detail: String(url) }),
  'wave:refresh': () => ({ message: 'El agente quiere volver a leer tu carpeta de música', detail: 'Lanza un escaneo de la carpeta abierta.' }),
};

// confirm(texto) -> Promise<boolean>. Lanza si la persona dice que no o si no hay forma de preguntarle.
async function confirmAgent(name, args, confirm) {
  const ask = CONFIRM[name]; if (!ask) return;
  if (!(await confirm(ask(args)))) throw new Error('La persona no ha aprobado el cambio.');
}

module.exports = { AGENT_CHANNELS, AGENT_MUTATION_CHANNELS, CONFIRM, confirmAgent };
