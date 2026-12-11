#!/usr/bin/env node
// Servidor MCP 'wave' por stdio. Todo pasa por el puente (agent-bridge.cjs): actúa sobre la ventana
// del agente, nunca sobre la de la persona. Inventario: vistas = fuentes de la barra (servidor, local,
// spotify, ajustes); menús Biblioteca/Ajustes/Atrás/Adelante = wave_navigate; Copiar, Pegar,
// Seleccionar todo quedan fuera (portapapeles bloqueado); Actualizar es wave_refresh, con confirmación.
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const { AGENT_CHANNELS } = require('../agent-channels.cjs');

// userData de Electron según plataforma; el harness (userData temporal) fija WAVE_AGENT_SOCK.
const userDataDir = () => process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Wave')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Wave')
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Wave');
const SOCK = process.env.WAVE_AGENT_SOCK || path.join(userDataDir(), 'agent.sock');

let conn = null, seq = 0;
const pending = new Map();
function connect() {
  if (conn) return conn;
  conn = new Promise((resolve, reject) => {
    const sock = net.createConnection(SOCK);
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('connect', () => resolve(sock));
    sock.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        const p = pending.get(msg.id); if (!p) continue;
        pending.delete(msg.id);
        msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
      }
    });
    const drop = (e) => {
      conn = null;
      for (const p of pending.values()) p.reject(new Error('puente cerrado: ' + (e?.message || 'desconectado')));
      pending.clear();
      reject(new Error(`No hay puente en ${SOCK}. Abre Wave con WAVE_AGENT_BRIDGE=1 (el puente está apagado por defecto).`));
    };
    sock.on('error', drop);
    sock.on('close', drop);
  });
  return conn;
}
async function bridge(op, params = {}) {
  const sock = await connect();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    sock.write(JSON.stringify({ id, op, ...params }) + '\n');
  });
}

const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });

const tools = {
  wave_navigate: {
    description: 'Navega en la ventana del agente sin tocar la de la persona. source cambia de vista; path/all abren carpeta o todas las canciones; step=-1/1 equivale a Atrás/Adelante.',
    inputSchema: obj({ source: { type: 'string', enum: ['server', 'local', 'spotify', 'settings'], description: 'Vista' }, path: str('Carpeta relativa a la raíz ("" = raíz)'), all: { type: 'boolean', description: 'Todas las canciones' }, step: { type: 'integer', enum: [-1, 1], description: 'Historial: -1 atrás, 1 adelante' } }),
    run: (a) => bridge('navigate', a),
  },
  wave_snapshot: {
    description: 'Resumen del DOM de la ventana del agente: ruta, botones y filas visibles con su texto.',
    inputSchema: obj({ selector: str('Limita el resumen a este selector CSS') }),
    run: (a) => bridge('snapshot', a),
  },
  wave_click: {
    description: 'Hace clic en la ventana del agente con eventos de entrada, sin enfocarla ni traerla al frente.',
    inputSchema: obj({ selector: str('Selector CSS del elemento'), text: str('O bien, texto visible del botón o fila') }),
    run: (a) => bridge('click', a),
  },
  wave_type: {
    description: 'Escribe en un campo de la ventana del agente; enter=true pulsa Intro al final.',
    inputSchema: obj({ selector: str('Selector CSS del campo'), text: str('Texto'), enter: { type: 'boolean', description: 'Pulsar Intro' } }, ['text']),
    run: (a) => bridge('type', a),
  },
  wave_eval: {
    description: 'Evalúa JavaScript solo en el webContents del agente y devuelve el resultado serializable.',
    inputSchema: obj({ expression: str('Expresión o bloque; puede devolver una promesa') }, ['expression']),
    run: (a) => bridge('eval', { expression: a.expression }),
  },
  wave_wait: {
    description: 'Espera en la ventana del agente a que exista un selector o a que una expresión sea verdadera.',
    inputSchema: obj({ selector: str('Selector CSS'), expression: str('Expresión JS'), timeout_ms: { type: 'integer', minimum: 0, maximum: 60000, description: 'Por defecto 5000' } }),
    run: async (a) => {
      if (!a.selector && !a.expression) throw new Error('Indica selector o expression.');
      const check = a.selector ? `!!document.querySelector(${JSON.stringify(a.selector)})` : `!!(${a.expression})`;
      const end = Date.now() + (a.timeout_ms ?? 5000);
      for (;;) {
        if (await bridge('eval', { expression: check })) return { ok: true };
        if (Date.now() >= end) throw new Error('Tiempo de espera agotado.');
        await new Promise((r) => setTimeout(r, 100));
      }
    },
  },
  wave_person_state: {
    description: 'Lee, sin modificarlo, el estado de la persona: ruta, selección y scroll de su ventana.',
    inputSchema: obj(),
    run: () => bridge('person-state'),
  },
};

// Una herramienta por canal de datos permitido. Cada canal debe estar en AGENT_CHANNELS (fuente única
// en agent-channels.cjs, que valida t8 contra CHANNELS); main rechaza el resto. Las mutaciones se ven en la ventana de la persona por wave:data-changed.
const CHANNELS = {
  'state': 'Estado general: servidor, carpeta, fuente y bandeja.',
  'local-all': 'Lee todas las canciones locales, con su propio control de cancelación aparte del de la persona.',
  'local-folder': 'Canciones de una carpeta local ya cargada (no escanea). args: [carpeta].',
  'sources': 'Fuentes configuradas.',
  'source-changes': 'Cambios pendientes de las fuentes.',
  'server-folders': 'Carpetas de la biblioteca del servidor.',
  'server-tracks': 'Canciones del servidor. args: [carpeta | "*"].',
  'edit-state': 'Estado de edición. args: ["local" | "server", operación].',
  'artwork': 'Carátula. args: ["local" | "server", id].',
  'waveform-audio': 'Audio para la forma de onda. args: ["local" | "server", id].',
  'track-wave': 'Forma de onda de una canción. args: [id].',
  'likes': 'Favoritos compartidos.',
  'cloud-history': 'Historial de cambios en la nube.',
  'sync-preview': 'Vista previa de la sincronización.',
  'session-list': 'Lista de sesiones.',
  'session-history': 'Historial de una sesión. args: [id].',
  'spotify-status': 'Estado de Spotify en el servidor.',
  'spotify-search': 'Búsqueda en Spotify. args: [consulta, offset, mercado].',
  'move': 'Mueve canciones dentro de la biblioteca (rechazado si hay un escaneo en curso).',
  'set-folder': 'Cambia la carpeta de música de la biblioteca local. Pide confirmación a la persona en su ventana. args: [ruta absoluta].',
  'set-server': 'Cambia el servidor de Wave. Pide confirmación a la persona en su ventana. args: [url].',
  'refresh': 'Vuelve a escanear la carpeta abierta. Pide confirmación a la persona en su ventana.',
  'like': 'Marca o quita un favorito. args: [track, liked:boolean].',
  'played': 'Registra una reproducción. args: [id].',
  'relocate': 'Reubica una canción en la nube. args: [track, carpeta].',
  'session-add-songs': 'Añade canciones a una sesión. args: [id, pick]; pick es obligatorio (sin él no hay diálogo y se rechaza).',
  'cloud-upload': 'Sube la biblioteca local a la nube.',
  'cloud-download': 'Descarga la biblioteca de la nube.',
  'cloud-undo-local': 'Deshace la última descarga local.',
  'cloud-cancel': 'Cancela la subida o descarga de la nube lanzada por el agente (no toca la de la persona).',
  'cloud-undo': 'Deshace un cambio de la nube. args: [id].',
  'sync-now': 'Sincroniza ahora.',
  'harmonic-edit': 'Edita datos armónicos.',
  'harmonic-analyze': 'Analiza armónicamente canciones.',
};
for (const [channel, description] of Object.entries(CHANNELS)) {
  tools['wave_' + channel.replace(/-/g, '_')] = {
    channel: 'wave:' + channel,
    description: `${description} Canal wave:${channel}.`,
    inputSchema: obj({ args: { type: 'array', items: {}, description: 'Argumentos posicionales del canal' } }),
    run: (a) => bridge('invoke', { channel: 'wave:' + channel, args: a.args || [] }),
  };
}

const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
const fail = (id, code, message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');

async function handle(msg) {
  const { id, method, params = {} } = msg;
  if (method === 'initialize') return reply(id, { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'wave', version: require('../package.json').version } });
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
  if (method === 'tools/call') {
    const tool = tools[params.name];
    if (!tool) return fail(id, -32602, 'Herramienta desconocida: ' + params.name);
    try {
      const result = await tool.run(params.arguments || {});
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(result ?? null) }] });
    } catch (e) {
      return reply(id, { content: [{ type: 'text', text: String(e?.message || e) }], isError: true });
    }
  }
  if (id !== undefined) fail(id, -32601, 'Método no soportado: ' + method);
}

if (require.main === module) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { fail(null, -32700, 'JSON inválido'); continue; }
      handle(msg);
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

// Herramientas cuyo canal no está en AGENT_CHANNELS (lista vacía = contrato coherente); lo usa t8.
const disallowedTools = () => Object.entries(tools).filter(([, t]) => t.channel && !AGENT_CHANNELS.has(t.channel)).map(([name]) => name);

module.exports = { tools, CHANNELS, SOCK, disallowedTools };
