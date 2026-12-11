// Fuente única de los canales IPC que el agente puede invocar. Todo lo que no está aquí queda bloqueado en handle().
// local-all y cloud-*: el agente tiene sus propios controladores de cancelación (job-slots.cjs), separados de la persona.
// set-folder, set-server y refresh están bloqueados: cambian library.root o config.server, o lanzan scan().
// El agente no abre ningún diálogo: lo muestra main sobre la ventana de la persona (confirmAgent) y sin su aprobación no se ejecuta.
// Bloqueados por regla: diálogos de archivo (folder, harmonic-pick, pickers), shell (reveal, open-spotify, open-volume),
// portapapeles (clipboard-command, copy, paste), ventana/bandeja (window-control, tray-remove) y todo lo de cuentas y
// credenciales (Spotify, Beatport, SoundCloud, enroll, tokens): el agente nunca los toca, ni con confirmación.
const AGENT_READ = ['state', 'volumes', 'artwork', 'waveform-audio', 'server-folders', 'server-tracks', 'edit-state', 'likes', 'cloud-history', 'spotify-status', 'spotify-search', 'local-all', 'cloud-cancel',
  'local-folder', 'sources', 'source-changes', 'track-wave', 'sync-preview', 'session-list', 'session-history'];
const AGENT_MUTATIONS = ['like', 'played', 'relocate', 'cloud-upload', 'cloud-download', 'cloud-undo-local', 'cloud-undo',
  'move', 'session-add-songs', 'sync-now', 'harmonic-edit', 'harmonic-analyze'];
const AGENT_CHANNELS = new Set([...AGENT_READ, ...AGENT_MUTATIONS].map((name) => 'wave:' + name));
const AGENT_MUTATION_CHANNELS = new Set([...AGENT_MUTATIONS].map((name) => 'wave:' + name));


// Texto que se enseña a la persona antes de ejecutar; sin entrada aquí, el canal no pide confirmación.
const CONFIRM = {};

// confirm(texto) -> Promise<boolean>. Lanza si la persona dice que no o si no hay forma de preguntarle.
async function confirmAgent(name, args, confirm) {
  const ask = CONFIRM[name]; if (!ask) return;
  if (!(await confirm(ask(args)))) throw new Error('La persona no ha aprobado el cambio.');
}

module.exports = { AGENT_CHANNELS, AGENT_MUTATION_CHANNELS, CONFIRM, confirmAgent };
