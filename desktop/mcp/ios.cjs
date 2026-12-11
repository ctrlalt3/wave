// WaveAgent en el iPhone (ios/WaveAgent/AgentServer.swift), vía iproxy: JSON por línea en 127.0.0.1.
// Independiente de wave_start: no usa session. register(mcp): ios_state, ios_act.
const net = require('node:net');
const {z} = require('zod');

const HOST = '127.0.0.1';
const MAX_LINE = 64 * 1024; // igual que AgentServer.maxLine
const CONNECT_MS = 5000;
const RESPONSE_MS = 5000;
const PLAY_MS = 15000; // play espera a la red y a la carga antes de responder

const OPS = ['resume','pause','toggle','next','previous','seek','shuffle','repeat','select','server','play'];
const ERRORS = {
  no_current:'No hay canción actual.',
  missing_at:'seek necesita "at" (segundos).',
  unknown_section:'Sección desconocida en "value".',
  invalid_url:'URL de servidor no válida.',
  missing_id:'play necesita "id".',
  no_server:'La app no tiene servidor configurado (op server).',
  unknown_op:'Operación desconocida.',
  unknown_cmd:'Comando desconocido para WaveAgent.',
  invalid_json:'WaveAgent no entendió la petición (JSON no válido).',
  line_too_long:'La línea supera el límite de 64 KB de WaveAgent.',
};

// WAVE_IOS_TIME_SCALE acorta los plazos en los tests.
const scaled = ms => ms * (Number(process.env.WAVE_IOS_TIME_SCALE) || 1);
const port = () => Number(process.env.WAVE_IOS_PORT) || 7771;
const unreachable = p => new Error(`No responde WaveAgent en ${HOST}:${p}: ¿iproxy ${p} ${p} y la app WaveAgent abierta?`);

// Una conexión por petición (AgentServer admite 4): se destruye siempre en settle.
function request(cmd, args = {}, ms = RESPONSE_MS) {
  const p = port();
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let buffer = '', done = false, timer;
    const settle = (error, value) => {
      if (done) return;
      done = true; clearTimeout(timer); socket.destroy();
      if (error) return reject(error);
      if (!value || typeof value !== 'object') return reject(new Error('Respuesta de WaveAgent no válida.'));
      if (value.ok === false) return reject(new Error(ERRORS[value.error] || `WaveAgent: ${value.error}`));
      resolve(value);
    };
    const wait = (limit, then) => { clearTimeout(timer); timer = setTimeout(() => settle(then()), limit); };
    wait(scaled(CONNECT_MS), () => unreachable(p));
    socket.on('error', () => settle(unreachable(p)));
    // iproxy acepta y cierra sin datos si WaveAgent no está.
    socket.on('close', () => settle(unreachable(p)));
    socket.on('data', chunk => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end < 0) { if (buffer.length > MAX_LINE) settle(new Error(ERRORS.line_too_long)); return; }
      try { settle(null, JSON.parse(buffer.slice(0, end))); } catch { settle(new Error('Respuesta de WaveAgent no válida.')); }
    });
    socket.setEncoding('utf8');
    socket.connect(p, HOST, () => {
      wait(scaled(ms), () => unreachable(p));
      socket.write(JSON.stringify({cmd, ...args}) + '\n');
    });
  });
}

// server cambia a qué backend apunta la app del iPhone: solo http(s) hacia localhost.
function checkServerUrl(url) {
  let u;
  try { u = new URL(url); } catch { u = null; }
  if (!u || !['http:','https:'].includes(u.protocol) || !['localhost','127.0.0.1'].includes(u.hostname))
    throw new Error('solo URLs locales: server exige http(s) hacia localhost o 127.0.0.1.');
}

const text = value => ({content:[{type:'text',text:JSON.stringify(value)}]});

function register(mcp) {
  mcp.registerTool('ios_state',{
    description:'Estado de WaveAgent en el iPhone (pantalla, reproductor, cola). Requiere iproxy y la app WaveAgent abierta; no depende de wave_start.',
    inputSchema:{queueLimit:z.number().int().min(0).max(50).default(10).describe('Canciones a cada lado de la actual')},
  },async({queueLimit}) => text(await request('state',{queueLimit})));

  mcp.registerTool('ios_act',{
    description:'Actúa sobre WaveAgent en un iPhone real (no aislado: usa su cuenta y servidor). Ops: '+OPS.join(', ')+'. "server" cambia el servidor de la app.',
    inputSchema:{
      op:z.enum(OPS),
      at:z.number().optional().describe('seek: segundos'),
      value:z.string().optional().describe('select: sección'),
      id:z.string().optional().describe('play: id de canción'),
      url:z.string().optional().describe('server: URL'),
    },
  },async({op,at,value,id,url}) => {
    if (op === 'server') checkServerUrl(url);
    const args = Object.fromEntries(Object.entries({at,value,id,url}).filter(([,v]) => v !== undefined));
    return text(await request('act',{op,...args},op === 'play' ? PLAY_MS : RESPONSE_MS));
  });
}

module.exports = {register, request};
