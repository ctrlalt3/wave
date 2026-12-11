// Fuente única de los canales IPC que el agente puede invocar. Todo lo que no está aquí queda bloqueado en handle().
// Bloqueados por regla (dialog, shell, clipboard, win, bandeja, cambios de raíz/servidor/cuentas, scan): window-control,
// clipboard-command, copy, paste, tray-remove, reveal, open-volume, folder, refresh, server, source, open-spotify.
const AGENT_READ = ['state', 'volumes', 'artwork', 'waveform-audio', 'server-folders', 'server-tracks', 'edit-state', 'likes', 'cloud-history', 'spotify-status', 'spotify-search',
  'local-all', 'local-folder', 'sources', 'source-changes', 'track-wave', 'sync-preview', 'session-list', 'session-history'];
const AGENT_MUTATIONS = ['like', 'played', 'relocate', 'cloud-upload', 'cloud-undo',
  'move', 'session-add-songs', 'sync-now', 'harmonic-edit', 'harmonic-analyze'];
const AGENT_CHANNELS = new Set([...AGENT_READ, ...AGENT_MUTATIONS].map((name) => 'wave:' + name));
const AGENT_MUTATION_CHANNELS = new Set([...AGENT_MUTATIONS].map((name) => 'wave:' + name));

module.exports = { AGENT_CHANNELS, AGENT_MUTATION_CHANNELS };
