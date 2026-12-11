// Fuente única de los canales IPC que el agente puede invocar. Todo lo que no está aquí queda bloqueado en handle().
// local-all y cloud-*: el agente tiene sus propios controladores de cancelación (job-slots.cjs), separados de la persona.
// Bloqueados por regla (dialog, shell, clipboard, win, bandeja, cambios de raíz/servidor/cuentas): window-control,
// clipboard-command, copy, paste, tray-remove, reveal, open-volume, folder, refresh, server, source, open-spotify.
const AGENT_READ = ['state', 'volumes', 'artwork', 'waveform-audio', 'server-folders', 'server-tracks', 'edit-state', 'likes', 'cloud-history', 'spotify-status', 'spotify-search', 'local-all', 'cloud-cancel'];
const AGENT_MUTATIONS = ['like', 'played', 'relocate', 'cloud-upload', 'cloud-download', 'cloud-undo-local', 'cloud-undo'];
const AGENT_CHANNELS = new Set([...AGENT_READ, ...AGENT_MUTATIONS].map((name) => 'wave:' + name));
const AGENT_MUTATION_CHANNELS = new Set([...AGENT_MUTATIONS, 'edit-state'].map((name) => 'wave:' + name));

module.exports = { AGENT_CHANNELS, AGENT_MUTATION_CHANNELS };
