// WaveAgent en el iPhone (ios/WaveAgent/AgentServer.swift): JSON por línea.
// Vía iproxy en 127.0.0.1 (por defecto) o, con WAVE_AGENT_TOKEN, por la LAN: descubre _waveagent._tcp con
// dns-sd y envía {"cmd":"auth","token":…} antes de cada comando. WAVE_AGENT_NAME elige entre varios iPhone y
// WAVE_AGENT_HOST/WAVE_AGENT_PORT saltan el descubrimiento. El token nunca va en argv ni en errores.
// Independiente de wave_start: no usa session. register(mcp): ios_state, ios_act.
const net = require('node:net');
const {spawn} = require('node:child_process');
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
  bad_token:'WaveAgent rechazó el token (WAVE_AGENT_TOKEN).',
  auth_required:'WaveAgent exige autenticación (WAVE_AGENT_TOKEN).',
};
const SERVICE = '_waveagent._tcp';
const DISCOVER_MS = 4000;
const deps = {spawn}; // los tests sustituyen dns-sd

// WAVE_IOS_TIME_SCALE acorta los plazos en los tests.
const scaled = ms => ms * (Number(process.env.WAVE_IOS_TIME_SCALE) || 1);
const port = () => Number(process.env.WAVE_IOS_PORT) || 7771;
const unreachable = p => new Error(`No responde WaveAgent en ${HOST}:${p}: ¿iproxy ${p} ${p} y la app WaveAgent abierta?`);

// Ejecuta dns-sd y devuelve su salida cuando vence el plazo (o al terminar). -B y -L no terminan solos.
function dnsSd(args, ms, stopWhen) {
  return new Promise((resolve, reject) => {
    let out = '', done = false, timer;
    const child = deps.spawn('dns-sd', args);
    const finish = error => {
      if (done) return;
      done = true; clearTimeout(timer); try { child.kill(); } catch {}
      error ? reject(error) : resolve(out);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { out += chunk; if (stopWhen && stopWhen(out)) finish(); });
    child.on('error', () => finish(new Error('No se pudo ejecutar dns-sd (¿macOS?).')));
    child.on('close', () => finish());
    timer = setTimeout(finish, ms);
  });
}

// Servicios _waveagent._tcp de la LAN: [{name, host, port}].
async function discover(ms = scaled(DISCOVER_MS)) {
  const browse = await dnsSd(['-B', SERVICE, 'local'], ms);
  const names = [...new Set([...browse.matchAll(/\sAdd\s.*?\s_waveagent\._tcp\.\s+(.+?)\s*$/gm)].map(m => m[1]))];
  const found = [];
  for (const name of names) {
    const out = await dnsSd(['-L', name, SERVICE, 'local'], ms, o => /can be reached at/.test(o));
    const m = out.match(/can be reached at\s+(\S+?)\.?:(\d+)/);
    if (m) found.push({name, host: m[1], port: Number(m[2])});
  }
  return found;
}

// Destino de la petición: LAN con token, o iproxy en 127.0.0.1.
async function target() {
  const token = process.env.WAVE_AGENT_TOKEN;
  if (!token) return {host: HOST, port: port(), token: null, unreachable: unreachable(port())};
  const fixed = process.env.WAVE_AGENT_HOST;
  if (fixed) {
    const p = Number(process.env.WAVE_AGENT_PORT);
    if (!p) throw new Error('WAVE_AGENT_HOST necesita WAVE_AGENT_PORT.');
    return {host: fixed, port: p, token, unreachable: new Error(`No responde WaveAgent en ${fixed}:${p}.`)};
  }
  const wanted = process.env.WAVE_AGENT_NAME;
  const found = (await discover()).filter(s => !wanted || s.name === wanted);
  if (!found.length) throw new Error(wanted ? `No encuentro "${wanted}" como ${SERVICE} en la red.` : `No encuentro ningún ${SERVICE} en la red: ¿WaveAgent abierto y en la misma wifi?`);
  if (found.length > 1) throw new Error(`Hay varios WaveAgent (${found.map(s => s.name).join(', ')}): elige uno con WAVE_AGENT_NAME.`);
  const {host, port: p} = found[0];
  return {host, port: p, token, unreachable: new Error(`No responde WaveAgent en ${host}:${p}.`)};
}

// Una conexión por petición (AgentServer admite 4): se destruye siempre en settle.
async function request(cmd, args = {}, ms = RESPONSE_MS) {
  const {host, port: p, token, unreachable: down} = await target();
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let buffer = '', done = false, timer, authing = Boolean(token);
    const settle = (error, value) => {
      if (done) return;
      done = true; clearTimeout(timer); socket.destroy();
      if (error) return reject(error);
      if (!value || typeof value !== 'object') return reject(new Error('Respuesta de WaveAgent no válida.'));
      if (value.ok === false) return reject(new Error(ERRORS[value.error] || `WaveAgent: ${value.error}`));
      resolve(value);
    };
    const wait = (limit, then) => { clearTimeout(timer); timer = setTimeout(() => settle(then()), limit); };
    const send = () => { wait(scaled(ms), () => down); socket.write(JSON.stringify({cmd, ...args}) + '\n'); };
    wait(scaled(CONNECT_MS), () => down);
    socket.on('error', () => settle(down));
    // iproxy acepta y cierra sin datos si WaveAgent no está.
    socket.on('close', () => settle(down));
    socket.on('data', chunk => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end < 0) { if (buffer.length > MAX_LINE) settle(new Error(ERRORS.line_too_long)); return; }
      let value;
      try { value = JSON.parse(buffer.slice(0, end)); } catch { return settle(new Error('Respuesta de WaveAgent no válida.')); }
      // Un único intento de auth: si falla, settle cierra la conexión.
      if (!authing) return settle(null, value);
      if (!value || value.ok !== true) return settle(null, value);
      authing = false; buffer = buffer.slice(end + 1); send();
    });
    socket.setEncoding('utf8');
    socket.connect(p, host, () => {
      if (!token) return send();
      wait(scaled(ms), () => down);
      socket.write(JSON.stringify({cmd: 'auth', token}) + '\n');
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

module.exports = {register, request, discover, deps};
