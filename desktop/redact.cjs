// Redacción de secretos compartida por mcp/logs.cjs y astral-reporter.cjs (sin dependencias: va empaquetado).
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
module.exports = {redact, HIDDEN};
