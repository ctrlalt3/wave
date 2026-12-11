#!/usr/bin/env node
// Servidor MCP 'wave' por stdio (JSON-RPC por línea). Habla con el puente de agent-bridge.cjs
// por el socket Unix de userData; todo ocurre en la ventana del agente, nunca en la de la persona.
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const SOCKET = process.env.WAVE_AGENT_SOCKET || path.join(os.homedir(), 'Library', 'Application Support', 'Wave', 'agent.sock');

// Canales de datos permitidos al agente: la lista única vive en agent-channels.cjs (t2).
let AGENT_CHANNELS = [];
try { ({ AGENT_CHANNELS } = require('../agent-channels.cjs')); } catch {}

// Inventario de la UI (ui/navigation.js): fuentes, disposición de la lista y vista de canción.
const SOURCES = ['server', 'local', 'spotify', 'settings'];
const target = {
  selector: { type: 'string', description: 'Selector CSS del elemento.' },
  text: { type: 'string', description: 'Texto visible del elemento, si no hay selector.' },
};

const TOOLS = [
  { name: 'wave_navigate', op: 'navigate',
    description: 'Cambia la vista de la ventana del agente (fuente, carpeta, todas las canciones, vista de canción). No mueve la de la persona.',
    inputSchema: { type: 'object', properties: {
      source: { type: 'string', enum: SOURCES, description: 'Fuente o sección.' },
      path: { type: 'string', description: 'Carpeta dentro de la biblioteca; vacío para la raíz.' },
      all: { type: 'boolean', description: 'Mostrar todas las canciones.' },
      view: { type: 'string', description: 'Disposición de la lista (la que guarda la UI como wave_view).' },
      song: { type: 'boolean', description: 'Abrir la vista «Ahora suena».' },
      query: { type: 'string', description: 'Texto de búsqueda.' },
    } } },
  { name: 'wave_snapshot', op: 'snapshot',
    description: 'Devuelve la ruta y el contenido visible (texto, controles y filas) de la ventana del agente.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string', description: 'Limita la captura a este selector.' } } } },
  { name: 'wave_click', op: 'click',
    description: 'Hace clic en un elemento de la ventana del agente sin enfocar ventanas.',
    inputSchema: { type: 'object', properties: target } },
  { name: 'wave_type', op: 'type',
    description: 'Escribe texto en un campo de la ventana del agente; con enter=true pulsa Intro al final.',
    inputSchema: { type: 'object', properties: { ...target, value: { type: 'string', description: 'Texto a escribir.' }, enter: { type: 'boolean' } }, required: ['value'] } },
  { name: 'wave_eval', op: 'eval',
    description: 'Evalúa JavaScript en la ventana del agente (nunca en el proceso principal) y devuelve el resultado serializable.',
    inputSchema: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] } },
  { name: 'wave_wait',
    description: 'Espera en la ventana del agente a que exista un selector o a que una expresión sea verdadera.',
    inputSchema: { type: 'object', properties: {
      selector: { type: 'string' }, expression: { type: 'string' },
      timeout: { type: 'number', description: 'Milisegundos; 5000 por defecto.' },
    } } },
  { name: 'wave_person_state', op: 'person-state',
    description: 'Lee, sin cambiarlo, el estado de la ventana de la persona: ruta, selección y scroll.',
    inputSchema: { type: 'object', properties: {} } },
  ...AGENT_CHANNELS.map((channel) => ({
    name: 'wave_' + channel.replace(/^wave:/, '').replace(/[^a-z0-9]+/gi, '_'), channel,
    description: `Llama al canal de datos ${channel} como la ventana del agente. Los cambios se difunden a la interfaz de la persona sin moverla.`,
    inputSchema: { type: 'object', properties: { args: { type: 'array', description: `Argumentos posicionales de ${channel}.`, items: {} } } },
  })),
];

let sock = null, seq = 0;
const pending = new Map();
function connect() {
  if (sock) return sock;
  sock = net.createConnection(SOCKET);
  let buf = '';
  sock.setEncoding('utf8');
  sock.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let res; try { res = JSON.parse(line); } catch { continue; }
      const p = pending.get(res.id); if (!p) continue;
      pending.delete(res.id);
      res.ok ? p.resolve(res.result) : p.reject(new Error(res.error));
    }
  });
  const fail = (e) => {
    sock = null;
    for (const p of pending.values()) p.reject(new Error(`puente de Wave no disponible (${SOCKET}): ${e?.message || 'cerrado'}. Abre Wave con WAVE_AGENT_BRIDGE=1.`));
    pending.clear();
  };
  sock.on('error', fail);
  sock.on('close', fail);
  return sock;
}
function bridge(req) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    connect().write(JSON.stringify({ ...req, id }) + '\n');
  });
}

async function wait({ selector, expression, timeout = 5000 }) {
  const check = selector ? `!!document.querySelector(${JSON.stringify(selector)})` : `!!(${expression})`;
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 100)))
    if (await bridge({ op: 'eval', expression: check })) return true;
  throw new Error('tiempo agotado esperando ' + (selector || expression));
}

async function call(name, args = {}) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error('herramienta desconocida: ' + name);
  if (name === 'wave_wait') return wait(args);
  if (tool.channel) return bridge({ op: 'invoke', channel: tool.channel, args: args.args || [] });
  return bridge({ ...args, op: tool.op });
}

const send = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
async function onMessage(msg) {
  const { id, method, params = {} } = msg;
  if (id === undefined) return;
  if (method === 'initialize') return send({ id, result: {
    protocolVersion: params.protocolVersion || '2025-06-18',
    capabilities: { tools: {} },
    serverInfo: { name: 'wave', version: require('../package.json').version },
  } });
  if (method === 'ping') return send({ id, result: {} });
  if (method === 'tools/list') return send({ id, result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
  if (method === 'tools/call') {
    try {
      const out = await call(params.name, params.arguments);
      return send({ id, result: { content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out ?? null) }] } });
    } catch (e) {
      return send({ id, result: { content: [{ type: 'text', text: String(e?.message || e) }], isError: true } });
    }
  }
  send({ id, error: { code: -32601, message: 'método no soportado: ' + method } });
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
  let i;
  while ((i = input.indexOf('\n')) >= 0) {
    const line = input.slice(0, i).trim(); input = input.slice(i + 1);
    if (!line) continue;
    try { onMessage(JSON.parse(line)); } catch { send({ id: null, error: { code: -32700, message: 'JSON inválido' } }); }
  }
});
process.stdin.on('end', () => { sock?.end(); });
