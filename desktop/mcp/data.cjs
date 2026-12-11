// Datos del usuario en la sesión (musicDir, engineDir) y modo de servicios reales.
const fs = require('node:fs/promises');
const path = require('node:path');

const LIMIT = 2*1024**3;
// Solo por variable de entorno del servidor MCP: ninguna herramienta puede activarlo.
const realServices = (env = process.env) => env.WAVE_MCP_REAL_SERVICES === '1';
const realHost = host => /(^|\.)(beatport\.com|spotify\.com|spotifycdn\.com|scdn\.co)$/.test(host);
const loginUrl = url => String(url).startsWith('https://accounts.spotify.com/authorize?');

// Devuelve la ruta real de una carpeta existente.
async function folder(value, name) {
  const info = path.isAbsolute(value) && await fs.stat(value).catch(() => null);
  if (!info || !info.isDirectory()) throw new Error(`${name} debe ser la ruta absoluta de una carpeta existente: ${value}`);
  return fs.realpath(value);
}

async function size(dir) {
  let total = 0;
  for (const entry of await fs.readdir(dir,{withFileTypes:true})) {
    const full = path.join(dir,entry.name);
    if (entry.isDirectory()) total += await size(full);
    else if (entry.isFile()) total += (await fs.stat(full)).size;
  }
  return total;
}

// Copia musicDir. Los enlaces simbólicos se omiten: en la copia seguirían apuntando a los originales.
async function copyMusic(source, target, limit = LIMIT) {
  const from = await folder(source,'musicDir');
  const bytes = await size(from);
  const gb = value => `${(value/1024**3).toFixed(2)} GB (${value} bytes)`;
  if (bytes > limit) throw new Error(`musicDir ocupa ${gb(bytes)} y el límite de copia es ${gb(limit)}. Elige una subcarpeta.`);
  await fs.cp(from,target,{recursive:true, preserveTimestamps:true, mode:fs.constants.COPYFILE_FICLONE,
    filter:async file => { const info = await fs.lstat(file); return info.isFile() || info.isDirectory(); }});
}

module.exports = {LIMIT, realServices, realHost, loginUrl, folder, copyMusic};
