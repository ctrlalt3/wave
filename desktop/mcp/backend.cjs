// Backend Flask real (mcp/backend.py), opcional.
// start({kind,temp,music,log}) -> null para usar el servidor falso, o {url} del backend propio (con / final).
// connected({kind,session}): enrola la app. stop(): mata el proceso; idempotente.
// register(mcp, session): wave_api. harness(h): orden 'enroll' en Electron.
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const {z} = require('zod');

const HIDDEN = '[oculto]';
const LIMIT = 4000;
let current = null; // {child, url, code, token}

function python() {
  const venv = path.join(__dirname,'..','..','.venv','bin','python');
  return process.env.WAVE_MCP_PYTHON || (fs.existsSync(venv) ? venv : 'python3');
}

// Sin variables WAVE_* ni credenciales del usuario: podrían apuntar a datos o cuentas reales.
function environment(temp, base) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(WAVE_|SPOTIFY_|REMOTE_TOKEN$|SCDL_BIN$)/.test(key)));
  const home = path.join(temp,'home');
  fs.mkdirSync(home,{recursive:true});
  return {...env, HOME:home, WAVE_BASE_DIR:base, HTTP_PROXY:'http://127.0.0.1:9', HTTPS_PROXY:'http://127.0.0.1:9', NO_PROXY:'127.0.0.1,localhost', http_proxy:'http://127.0.0.1:9', https_proxy:'http://127.0.0.1:9', no_proxy:'127.0.0.1,localhost'};
}

async function start({kind,temp,music,log}) {
  if (kind !== 'flask') return null;
  const base = path.join(temp,'flask');
  fs.cpSync(music,path.join(base,'downloads'),{recursive:true});
  const bin = python();
  const child = spawn(bin,['-u','-B',path.join(__dirname,'backend.py')],{env:environment(temp,base), stdio:['pipe','pipe','pipe']});
  const run = current = {child};
  let level = 'info', last = '';
  readline.createInterface({input:child.stderr}).on('line',raw => {
    const line = raw.replace(/\x1b\[[0-9;]*m/g,'');
    const status = / HTTP\/[\d.]+" (\d{3}) /.exec(line)?.[1];
    // Las líneas sin nivel (trazas) heredan el anterior.
    if (status) level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    else if (/^(ERROR|CRITICAL|Traceback)/.test(line)) level = 'error';
    else if (/^WARNING/.test(line)) level = 'warn';
    else if (/^(INFO|DEBUG)/.test(line)) level = 'info';
    if (line.trim()) last = line;
    log('backend',level,line);
  });
  const ready = await new Promise((resolve,reject) => {
    const fail = reason => { clearTimeout(timer); reject(new Error(`El backend Flask no arrancó (${bin}): ${reason}. Instala requirements.txt en .venv o define WAVE_MCP_PYTHON.`)); };
    const timer = setTimeout(() => fail('sin respuesta en 20 s'),20000);
    child.on('error',error => fail(error.message));
    // 'close' llega después de leer stderr, así el motivo está completo.
    child.on('close',code => { fail(last || `código ${code}`); if (run.url) log('backend','error',`El backend Flask se cerró (código ${code}).`); });
    readline.createInterface({input:child.stdout}).once('line',line => {
      clearTimeout(timer);
      try { resolve(JSON.parse(line)); } catch { fail('respuesta de arranque no válida'); }
    });
  });
  Object.assign(run,{url:`http://127.0.0.1:${ready.port}/`, code:ready.code, token:ready.token});
  return {url:run.url};
}

async function connected({kind,session}) {
  if (kind === 'flask') await session.call('enroll',current.code);
}

async function stop() {
  const run = current; if (!run) return;
  current = null;
  run.url = null; // cierre pedido: no se registra como error
  const {child} = run;
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit',resolve));
  const force = setTimeout(() => child.kill('SIGKILL'),3000);
  child.kill(); await exited; clearTimeout(force);
}

// Oculta el token de la sesión y cualquier token o código que devuelva un endpoint.
const hide = (text, token) => text.replaceAll(token,HIDDEN).replace(/("(?:[\w-]*token|code|secret|password)"\s*:\s*)"[^"]*"/gi,`$1"${HIDDEN}"`);

function register(mcp, session) {
  mcp.registerTool('wave_api',{
    description:'Llama a un endpoint del backend Flask de la sesión (requiere wave_start con backend "flask"). Autenticado; devuelve estado, cuerpo acotado y la URL local de la web.',
    inputSchema:{
      method:z.enum(['GET','POST','PUT','PATCH','DELETE','HEAD']).default('GET'),
      path:z.string().describe('Ruta, p. ej. /api/folders'),
      body:z.any().optional().describe('Cuerpo JSON'),
    },
  },async({method,path:route,body}) => {
    if (!session.active()) throw new Error('Wave no está arrancada: usa wave_start con backend: "flask".');
    if (!current?.url) throw new Error('Esta sesión usa el servidor falso: reinicia con wave_start y backend: "flask".');
    const {url:base,token} = current;
    // Siempre relativa al backend local: el token no puede salir a otro host.
    const target = new URL('.'+(route.startsWith('/') ? route : '/'+route),base);
    if (target.origin !== new URL(base).origin) throw new Error('La ruta debe ser del backend local.');
    const headers = {Authorization:`Bearer ${token}`};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(target,{method,headers,redirect:'manual',signal:AbortSignal.timeout(25000), body:body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)});
    const type = response.headers.get('content-type') || '';
    let content;
    if (!type || /json|text|xml|javascript/.test(type)) {
      content = hide(await response.text(),token);
      if (content.length > LIMIT) content = `${content.slice(0,LIMIT)}… (${content.length} caracteres en total)`;
    } else {
      content = `(${type}, ${response.headers.get('content-length') || '?'} bytes, no se muestra)`;
      await response.body?.cancel();
    }
    return {content:[{type:'text',text:`HTTP ${response.status} (web: ${base})\n${content}`}]};
  });
}

function harness(h) {
  // La primera sincronización llega antes del alta y da 401: se repite para no dejar el aviso "sin acceso".
  h.command('enroll',code => h.window().webContents.executeJavaScript(`window.wave.enroll(${JSON.stringify(code)}).then(() => window.wave.syncNow())`));
}

module.exports = {start, connected, stop, register, harness};
