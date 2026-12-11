// Fase 3: búfer de logs y wave_logs.
// add(source, level, message): corre en server.cjs. Recibe los h.log() de la app, su stdout/stderr y el backend.
//   Fuentes: 'main', 'console', 'ipc', 'net', 'effect', 'backend'. Niveles: 'info', 'warn', 'error'.
// register(mcp, session): registra wave_logs (funciona también sin sesión activa).
// harness(h): corre en Electron ANTES de require main.cjs: envuelve ipcMain.handle y net.fetch
//   y captura consola y excepciones; todo se envía con h.log(...).
const {z} = require('zod');

const SOURCES = ['main','console','ipc','net','effect','backend'];
const LEVELS = ['info','warn','error'];
const HIDDEN = '[oculto]';
// Cubre Wave, Beatport y Spotify (modo real): access/refresh/device token, client_secret, sesión y CSRF.
const SECRET_KEY = '(?:token|secret|password|passwd|api[-_]?key|code_verifier|credential|session_?id|csrf|sp_dc|sp_key)[\\w-]*';
// Separador de clave: valor, también en JSON escapado (\"clave\":\"valor\").
const SEPARATOR = `\\\\?["']?\\s*[:=]\\s*(?:\\\\")?`;
const quoted = n => `(["'])(?:\\\\.|(?!\\${n})[^\\\\])*\\${n}`;
const RULES = [
  // Cabeceras y cookies: valor entre comillas o, sin ellas, el resto de la línea.
  [new RegExp(`((?:authorization|cookies?)${SEPARATOR})(?:${quoted(2)}|[^\\r\\n]+)`,'gi'), `$1$2${HIDDEN}$2`],
  [/\b(bearer\s+)[\w.~+/=-]{8,}/gi, `$1${HIDDEN}`],
  // clave=valor, clave: valor y JSON.
  [new RegExp(`(${SECRET_KEY}${SEPARATOR})(?:${quoted(2)}|[^\\s"'&,;}\\]]+)`,'gi'), `$1$2${HIDDEN}$2`],
  [/([?&](?:code|sig|signature|key)=)[^&\s"']+/gi, `$1${HIDDEN}`],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, HIDDEN],
];
const redact = text => RULES.reduce((out,[pattern,replacement]) => out.replace(pattern,replacement),String(text));

// Para recortar antes de enviar al búfer: se redacta primero o un secreto cortado no se reconocería.
const brief = (text, max) => redact(text).slice(0,max);

// Búfer circular. Redacta al entrar: los secretos no se guardan.
function createBuffer(max = 2000) {
  const entries = [];
  return {
    add(source, level, message) {
      // Se redacta antes de recortar para no dejar medio secreto sin reconocer.
      let clean = redact(String(message).slice(0,20000));
      if (clean.length > 1000) clean = clean.slice(0,1000)+'…';
      entries.push({time:Date.now(),source,level,message:clean});
      if (entries.length > max) entries.shift();
    },
    // level es el mínimo: 'warn' incluye 'error'. Devuelve las últimas `limit` en orden cronológico.
    query({source, level = 'info', contains, limit = 50} = {}) {
      const min = LEVELS.indexOf(level), needle = contains?.toLowerCase();
      const found = entries.filter(e => (!source || e.source === source) && LEVELS.indexOf(e.level) >= min && (!needle || e.message.toLowerCase().includes(needle)));
      return {total:found.length, entries:found.slice(-limit)};
    },
  };
}

const buffer = createBuffer();
const add = (source, level, message) => buffer.add(source,level,message);

function register(mcp) {
  mcp.registerTool('wave_logs',{
    description:'Logs de la sesión (también tras wave_stop): consola, proceso principal, IPC, red, efectos bloqueados y backend. Secretos ocultos.',
    inputSchema:{
      source:z.enum(SOURCES).optional(),
      level:z.enum(LEVELS).default('info').describe('Nivel mínimo'),
      contains:z.string().optional().describe('Texto a buscar'),
      limit:z.number().int().min(1).max(500).default(50).describe('Últimas N líneas'),
    },
  },async filters => {
    const {total,entries} = buffer.query(filters);
    const lines = entries.map(e => `${new Date(e.time).toISOString().slice(11,23)} ${e.source}:${e.level} ${e.message}`);
    if (total > entries.length) lines.unshift(`(${entries.length} de ${total}; sube limit o filtra)`);
    return {content:[{type:'text',text:lines.join('\n') || 'Sin entradas.'}]};
  });
}

function harness(h) {
  const {app, ipcMain, net, session} = require('electron');
  const describe = error => error?.stack || error?.message || String(error);
  const bare = url => String(url).startsWith('data:') ? 'data:…' : String(url).split('?')[0];

  const originalHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => originalHandle(channel,async(...args) => {
    const start = Date.now();
    try {
      const result = await fn(...args);
      h.log('ipc','info',`${channel} ok ${Date.now()-start} ms`);
      return result;
    } catch (error) {
      h.log('ipc','error',`${channel} falló en ${Date.now()-start} ms: ${error?.message || error}`);
      throw error;
    }
  });

  const originalFetch = net.fetch;
  net.fetch = async(input, options) => {
    const start = Date.now(), name = `${options?.method || input.method || 'GET'} ${bare(input.url || input)}`;
    try {
      const response = await originalFetch(input,options);
      h.log('net',response.ok?'info':'warn',`main ${name} ${response.status} ${Date.now()-start} ms`);
      return response;
    } catch (error) {
      h.log('net','error',`main ${name} falló en ${Date.now()-start} ms: ${error?.message || error}`);
      throw error;
    }
  };
  // Red del renderer. Sin webContentsId es net.fetch, que ya se registra arriba.
  app.whenReady().then(() => {
    const {webRequest} = session.defaultSession;
    webRequest.onCompleted(d => { if (d.webContentsId && !d.url.startsWith('file:')) h.log('net',d.statusCode >= 400?'warn':'info',`ui ${d.method} ${bare(d.url)} ${d.statusCode}`); });
    webRequest.onErrorOccurred(d => { if (d.webContentsId) h.log('net','error',`ui ${d.method} ${bare(d.url)} ${d.error}`); });
  });

  app.on('web-contents-created',(_event,contents) => {
    contents.on('console-message',({level,message,sourceId,lineNumber}) =>
      h.log('console',level === 'warning' ? 'warn' : level === 'error' ? 'error' : 'info',sourceId ? `${message} (${sourceId.split('/').pop()}:${lineNumber})` : message));
    contents.on('preload-error',(_e,file,error) => h.log('main','error',`error en preload ${file}: ${describe(error)}`));
    contents.on('render-process-gone',(_e,details) => h.log('main','error',`el renderer murió: ${details.reason}`));
  });
  process.on('uncaughtExceptionMonitor',error => h.log('main','error',`excepción no capturada: ${describe(error)}`));
  process.on('unhandledRejection',error => h.log('main','error',`promesa rechazada sin capturar: ${describe(error)}`));
}

module.exports = {add, register, harness, redact, brief, createBuffer};
