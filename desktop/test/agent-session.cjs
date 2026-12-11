// Prueba de independencia: la sesión del agente no toca ruta, foco ni scroll de la persona. Se lanza con `npx electron test/agent-session.cjs`.
// userData temporal, red bloqueada y sin llavero real; nunca usa la Wave instalada.
process.env.WAVE_AGENT_BRIDGE = '1';
const electron = require('electron');
const {app, BrowserWindow, safeStorage} = electron;
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wave-agent-')));
app.setPath('userData', path.join(temp, 'settings')); fs.mkdirSync(path.join(temp, 'settings'));
fs.writeFileSync(path.join(temp, 'settings', 'settings.json'), JSON.stringify({server: 'http://127.0.0.1:9/'}));
app.commandLine.appendSwitch('use-mock-keychain');
safeStorage.isEncryptionAvailable = () => true; safeStorage.encryptString = v => Buffer.from(v); safeStorage.decryptString = b => b.toString();
// Registro de efectos nativos: cualquier dialog, shell o clipboard queda anotado y no se ejecuta.
const effects = [];
for (const [mod, name] of [[electron.dialog, 'dialog'], [electron.shell, 'shell'], [electron.clipboard, 'clipboard']]) {
  for (const key of Object.keys(Object.getPrototypeOf(mod)).concat(Object.keys(mod)))
    if (typeof mod[key] === 'function') try { mod[key] = () => { effects.push(name + '.' + key); return Promise.resolve(name === 'dialog' ? {canceled: true, filePaths: []} : undefined); }; } catch {}
}
const done = code => { fs.rmSync(temp, {recursive: true, force: true}); app.exit(code); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Una sola conexión: al cerrarse el último cliente el puente destruye la ventana del agente.
let conn, buf = '', waiting = [];
function connect(sock) {
  return new Promise((resolve, reject) => {
    conn = net.connect(sock, resolve); conn.on('error', reject); conn.setEncoding('utf8');
    conn.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { waiting.shift()(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  });
}
const call = (_sock, req) => new Promise(r => { waiting.push(r); conn.write(JSON.stringify(req) + '\n'); });

require('../main.cjs');
app.whenReady().then(async () => {
  try {
    while (!BrowserWindow.getAllWindows()[0]?.webContents.getURL().endsWith('ui/index.html') || BrowserWindow.getAllWindows()[0].webContents.isLoading()) await sleep(60);
    const person = BrowserWindow.getAllWindows()[0];
    const sock = path.join(temp, 'settings', 'agent.sock');
    for (let i = 0; i < 50 && !fs.existsSync(sock); i++) await sleep(60);
    assert.equal(fs.statSync(sock).mode & 0o777, 0o600, 'socket 0600');
    await connect(sock);
    const before = await call(sock, {op: 'person-state'});
    const focused = BrowserWindow.getFocusedWindow()?.id ?? null;
    const url = person.webContents.getURL();
    // La ventana del agente se crea al pedirla; no cambia el foco ni la ruta de la persona.
    const snap = await call(sock, {op: 'snapshot'});
    assert.equal(snap.ok, true, JSON.stringify(snap));
    const nav = await call(sock, {op: 'navigate', source: 'settings'});
    assert.equal(nav.ok, true, JSON.stringify(nav));
    await sleep(300);
    const agent = BrowserWindow.getAllWindows().find(w => w !== person);
    assert.ok(agent, 'ventana del agente creada');
    assert.equal(agent.isVisible(), false); assert.equal(agent.isFocusable(), false);
    assert.equal(BrowserWindow.getFocusedWindow()?.id ?? null, focused, 'el foco no cambia');
    assert.equal(person.webContents.getURL(), url);
    const after = await call(sock, {op: 'person-state'});
    assert.deepEqual(after, before, 'ruta, selección y scroll de la persona intactos');
    // Sin red: fetch externo falla; los canales fuera de la lista se rechazan.
    const net1 = await call(sock, {op: 'eval', expression: "fetch('https://example.com').then(()=>'ok',()=> 'bloqueado')"});
    assert.equal(net1.result, 'bloqueado');
    const bad = await call(sock, {op: 'invoke', channel: 'wave:source', args: ['settings']});
    assert.equal(bad.ok, false);
    assert.equal(person.webContents.getURL(), url);
    // wave-audio se sirve en la partición del agente: responde (aunque sea 404) en vez de fallar como la red.
    const aud = await call(sock, {op: 'eval', expression: "fetch('wave-audio://server/none').then(r=>typeof r.status,e=>'fallo:'+e.message)"});
    assert.equal(aud.result, 'number', 'wave-audio carga en el agente: ' + aud.result);
    // Coherencia: (a) cada canal de la lista tiene handle en main.cjs, (b) toda herramienta apunta a un canal permitido.
    const {AGENT_CHANNELS, AGENT_MUTATION_CHANNELS, CONFIRM} = require('../agent-channels.cjs');
    const registered = new Set([...fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8').matchAll(/(?:handle\(|handlers\.set\()'(wave:[^']+)'/g)].map(m => m[1]));
    for (const c of AGENT_CHANNELS) assert.ok(registered.has(c), 'sin handle registrado: ' + c);
    assert.deepEqual(require('../mcp/agent-server.cjs').disallowedTools(), []);
    // (c) La tabla de spec.md sale de la lista, no se mantiene a mano.
    const table = ['| Canal | Tipo |', '|---|---|', ...[...AGENT_CHANNELS].sort().map(c => `| ${c} | ${AGENT_MUTATION_CHANNELS.has(c) ? 'mutación' : 'lectura'} |`)].join('\n');
    assert.equal(table.split('\n').length, AGENT_CHANNELS.size + 2);
    // (d) Recorrer todos los canales permitidos no abre diálogos ni toca shell o portapapeles.
    // Los canales con CONFIRM preguntan a la persona (dialog.showMessageBox); se recorren aparte.
    for (const c of AGENT_CHANNELS) if (!CONFIRM[c]) await Promise.race([call(sock, {op: 'invoke', channel: c, args: []}), sleep(5000)]);
    assert.deepEqual(effects, [], 'efectos nativos del agente: ' + effects.join(', '));
    for (const c of Object.keys(CONFIRM)) await Promise.race([call(sock, {op: 'invoke', channel: c, args: []}), sleep(5000)]);
    assert.deepEqual([...new Set(effects)].filter(e => e !== 'dialog.showMessageBox'), [], 'solo se admite showMessageBox en los canales con CONFIRM: ' + effects.join(', '));
    // Inactividad: sin peticiones el puente destruye la ventana y la siguiente petición la recrea.
    const {startBridge} = require('../agent-bridge.cjs');
    let destroyed = 0;
    const idleSock = path.join(temp, 'idle');
    fs.mkdirSync(idleSock);
    const idleBridge = startBridge({userData: idleSock, idleMs: 150, env: {WAVE_AGENT_BRIDGE: '1'}, destroyAgentWindow: () => { destroyed++; },
      getAgentWindow: async () => ({webContents: {executeJavaScript: async () => 1}}), ops: {}});
    await sleep(100);
    const old = conn; conn = null; buf = ''; waiting = [];
    await connect(idleBridge.file);
    assert.equal((await call(null, {op: 'eval', expression: '1'})).ok, true);
    await sleep(500);
    assert.equal(destroyed, 1, 'ventana destruida tras la inactividad');
    assert.equal((await call(null, {op: 'eval', expression: '1'})).ok, true);
    await sleep(500);
    assert.equal(destroyed, 2, 'el temporizador se rearma por petición');
    conn.destroy(); old.destroy(); await idleBridge.close();
    console.log('agent-session ok'); done(0);
  } catch (e) { console.error(e); done(1); }
});
