// Puente local para el agente: socket Unix 0600 en userData, sin TCP, JSON por línea.
// Activo por defecto (nada más arranca Wave para el MCP); WAVE_AGENT_BRIDGE=0 lo apaga. Las dependencias llegan inyectadas desde main.cjs.
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { AGENT_CHANNELS } = require('./agent-channels.cjs');

// Errores propios del puente: su mensaje es seguro de devolver. Cualquier otro (rutas, pilas, ops) se registra y se oculta.
const pub = (msg) => Object.assign(new Error(msg), { pub: true });

function startBridge({ userData, getAgentWindow, destroyAgentWindow, ops, env = process.env, idleMs = 5 * 60 * 1000 }) {
  if (env.WAVE_AGENT_BRIDGE === '0') return null;
  const file = path.join(userData, 'agent.sock');
  try { fs.unlinkSync(file); } catch {}
  let clients = 0;
  let idle = null;
  // Sin peticiones durante idleMs se destruye la ventana; la siguiente la recrea. Se arma por petición, sin sondeo.
  const touch = () => { clearTimeout(idle); idle = setTimeout(destroyAgentWindow, idleMs); idle.unref(); };

  // eval solo actúa sobre el webContents del agente; el resto lo resuelve ops.
  const run = async (req) => {
    if (req.op === 'person-state') return ops.personState();
    if (req.op === 'invoke') {
      const channel = String(req.channel);
      // Defensa en profundidad: solo se reenvían canales de la lista cerrada, además del filtro de handle().
      if (!AGENT_CHANNELS.has(channel)) throw pub('canal no permitido para el agente');
      return ops.invoke(channel, Array.isArray(req.args) ? req.args : []);
    }
    if (!['snapshot', 'click', 'type', 'eval', 'navigate'].includes(req.op)) throw pub('op desconocida: ' + req.op);
    touch();
    const wc = (await getAgentWindow()).webContents;
    if (req.op === 'eval') return wc.executeJavaScript(String(req.expression ?? req.code ?? ''), true);
    return ops[req.op](wc, req);
  };

  const server = net.createServer((sock) => {
    clients++;
    let buf = '';
    const reply = (o) => sock.writable && sock.write(JSON.stringify(o) + '\n');
    sock.setEncoding('utf8');
    sock.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let req;
        try { req = JSON.parse(line); } catch { reply({ ok: false, error: 'JSON inválido' }); continue; }
        run(req).then(
          (result) => reply({ id: req.id, ok: true, result }),
          (e) => {
            if (!e?.pub) console.error('[agent-bridge]', req.op, e);
            reply({ id: req.id, ok: false, error: e?.pub ? e.message : 'error interno del puente' });
          });
      }
    });
    sock.on('close', () => { if (--clients === 0) { clearTimeout(idle); destroyAgentWindow(); } });
    sock.on('error', () => {});
  });
  // umask 0o177 mientras se enlaza: el socket nace 0600, sin ventana para otros usuarios.
  const umask = process.umask(0o177);
  try { server.listen(file, () => fs.chmodSync(file, 0o600)); } finally { process.umask(umask); }
  return { file, close: () => new Promise((r) => { server.close(() => { try { fs.unlinkSync(file); } catch {} r(); }); }) };
}

module.exports = { startBridge };
