// Cliente de la API oficial de Beatport (v4) para buscar y previsualizar.
// Usa la sesión que ya guarda beatportdl (beatportdl-credentials.json); la renueva cuando caduca
// y la reescribe de forma atómica con los mismos campos para que beatportdl siga funcionando.
// Nunca devuelve, registra ni envía los tokens fuera de api.beatport.com.
const fs = require('node:fs/promises');
const path = require('node:path');
const {execFile} = require('node:child_process');

const API = 'https://api.beatport.com/v4/';
const FALLBACK_CLIENT_ID = '0GIvkCltVIuPkkwSJHp6NDb3s0potTjLBQr388Dd'; // identificador público de la documentación de la API
const SAMPLE_HOSTS = new Set(['geo-samples.beatport.com', 'samples.beatport.com']);
const SESSION_EXPIRED = 'Tu sesión de Beatport ha caducado y no se ha podido renovar sola. Abre beatportdl, inicia sesión otra vez y pulsa «Reintentar».';
const UNREACHABLE = 'No se puede conectar con Beatport. Revisa tu conexión a internet.';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fresh = (c, rejected) => Boolean(c.access_token) && c.access_token !== rejected && (Number(c.issued_at) || 0) + (Number(c.expires_in) || 0) - 120 > Date.now() / 1000;
const URL_TYPES = {track: 'tracks', release: 'releases', chart: 'charts', playlist: 'playlists', playlists: 'playlists', artist: 'artists', label: 'labels', genre: 'genres'};

function parseBeatportUrl(value) {
  let url; try { url = new URL(String(value).trim()); } catch { return null; }
  if (!/(^|\.)beatport\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  // /playlists/share/123 · /library/playlists/123 · /track/slug/123 · /genre/slug/5/top-100 · /chart/slug/123
  if (parts[0] === 'playlists' && parts[1] === 'share' && /^\d+$/.test(parts[2] || '')) return {type: 'playlists', id: Number(parts[2])};
  if (parts[0] === 'library' && parts[1] === 'playlists' && /^\d+$/.test(parts[2] || '')) return {type: 'playlists', id: Number(parts[2])};
  const kind = URL_TYPES[parts[0]]; if (!kind) return null;
  const id = parts.slice(1).find(part => /^\d+$/.test(part)); if (!id) return null;
  if (kind === 'genres') return {type: 'genres', id: Number(id)};
  return {type: kind, id: Number(id)};
}

function normalizeName(value) {
  // NFKD también pasa letras decorativas (𝐒𝐀𝐋𝐙𝐊𝐄) a normales; ø, æ y ß no se descomponen solas.
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd')
    .replace(/\.(mp3|flac|wav|aiff?|m4a|ogg)$/i, '').replace(/\b(feat|ft|featuring)\.?\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

class BeatportClient {
  constructor({credentialsDir, fetch, delays = [500, 1500], timeout = 12000}) {
    this.credentialsDir = credentialsDir; this.fetch = fetch; this.delays = delays; this.timeout = timeout;
    this.samples = new Map(); this.images = new Map(); this.clientId = null; this.renewing = null; this.unsaved = null; this.loginFailedAt = 0;
  }
  get credentialsPath() { return path.join(this.credentialsDir(), 'beatportdl-credentials.json'); }
  async readCredentials() {
    const file = this.credentialsPath;
    for (let attempt = 0; ; attempt++) {
      try {
        const stored = JSON.parse(await fs.readFile(file, 'utf8'));
        // Si no se pudo guardar la última renovación, la copia en memoria es la buena.
        return this.unsaved?.file === file && this.unsaved.value.issued_at > (stored.issued_at || 0) ? this.unsaved.value : stored;
      } catch (error) {
        if (error.code === 'EPERM' || error.code === 'EACCES') throw new Error('Wave no tiene permiso para leer la carpeta de beatportdl. Dáselo en Ajustes del Sistema → Privacidad y seguridad → Archivos y carpetas.');
        if (error.code === 'ENOENT') {
          if (!await fs.stat(path.dirname(file)).catch(() => null)) throw new Error(`No se encuentra la carpeta de beatportdl (${path.dirname(file)}). Si está en un disco externo, conéctalo.`);
          throw new Error('No hay sesión de Beatport. Inicia sesión una vez con beatportdl y vuelve a intentarlo.');
        }
        // JSON a medias: beatportdl puede estar escribiéndolo en este momento.
        if (attempt >= this.delays.length) throw new Error('No se puede leer la sesión de Beatport. Inicia sesión otra vez con beatportdl.');
        await sleep(this.delays[attempt]);
      }
    }
  }
  // Petición con tiempo límite y reintentos ante cortes de red, 429 y errores 5xx.
  // Con idempotent=false (crear playlists) solo se repite el 429, que Beatport no llega a procesar.
  async request(url, options = {}, idempotent = true) {
    for (let attempt = 0; ; attempt++) {
      const last = attempt >= this.delays.length;
      let response, data;
      try {
        response = await this.fetch(url, {...options, signal: AbortSignal.timeout(this.timeout)});
        if (response.status !== 204) data = await response.json().catch(error => { if (error instanceof SyntaxError) return undefined; throw error; });
      } catch (error) {
        if (idempotent && !last) { await sleep(this.delays[attempt]); continue; }
        throw new Error(error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'Beatport tarda demasiado en responder.' : UNREACHABLE);
      }
      const broken = response.ok && response.status !== 204 && (!data || typeof data !== 'object');
      const transient = response.status === 429 || (idempotent && (response.status >= 500 || broken));
      if (transient && !last) {
        const retryAfter = Number(response.headers?.get('retry-after')) * 1000;
        await sleep(Math.min(retryAfter || this.delays[attempt], 5000)); continue;
      }
      if (response.status === 429) throw new Error('Beatport está limitando las peticiones. Espera un minuto.');
      if (response.status >= 500) throw new Error(`Beatport está teniendo problemas (error ${response.status}). Prueba en unos minutos.`);
      if (broken) throw new Error('Beatport ha respondido algo que Wave no entiende. Si usas una wifi con página de acceso, entra en ella primero.');
      return {response, data: data ?? null};
    }
  }
  async publicClientId() {
    if (this.clientId) return this.clientId;
    try {
      const page = await (await this.fetch(API + 'docs/', {signal: AbortSignal.timeout(this.timeout)})).text();
      for (const script of [...page.matchAll(/src="(\/static\/[^"]+\.js)"/g)].map(m => m[1])) {
        const code = await (await this.fetch('https://api.beatport.com' + script, {signal: AbortSignal.timeout(this.timeout)})).text();
        const found = /API_CLIENT_ID:\s*'([A-Za-z0-9]{20,})'/.exec(code); if (found) return (this.clientId = found[1]);
      }
    } catch {}
    return FALLBACK_CLIENT_ID;
  }
  // Token válido. `rejected` es el que Beatport acaba de rechazar con un 401.
  async token(rejected) {
    const credentials = await this.readCredentials();
    if (fresh(credentials, rejected)) return credentials.access_token;
    // Una sola renovación a la vez: el refresh_token es de un solo uso.
    this.renewing ||= this.renew(rejected).finally(() => { this.renewing = null; });
    return (await this.renewing).access_token;
  }
  async renew(rejected) {
    const file = this.credentialsPath;
    const credentials = await this.readCredentials(); // beatportdl u otra petición pueden haberlo renovado ya
    if (fresh(credentials, rejected)) return credentials;
    if (!credentials.refresh_token) return this.relogin(credentials);
    const body = new URLSearchParams({grant_type: 'refresh_token', refresh_token: credentials.refresh_token, client_id: await this.publicClientId()});
    const {response, data} = await this.request(API + 'auth/o/token/', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: body.toString()});
    if (!response.ok || !data?.access_token) {
      const latest = await this.readCredentials();
      if (latest.refresh_token !== credentials.refresh_token && fresh(latest, rejected)) return latest;
      return this.relogin(latest);
    }
    const next = {...credentials, ...data, issued_at: Math.floor(Date.now() / 1000)};
    const temp = `${file}.wave-${process.pid}.tmp`;
    try { await fs.writeFile(temp, JSON.stringify(next), {mode: 0o600, flush: true}); await fs.rename(temp, file); this.unsaved = null; }
    catch { this.unsaved = {file, value: next}; await fs.rm(temp, {force: true}).catch(() => {}); }
    return next;
  }
  // Si Beatport no acepta la renovación, beatportdl sí puede entrar otra vez con el usuario y la contraseña de su
  // configuración (Wave no los lee). Se le pide una búsqueda cualquiera y se recoge la sesión que guarda.
  async relogin(old) {
    const file = this.credentialsPath, dir = path.dirname(file), bin = path.join(dir, 'beatportdl');
    // Tras un intento fallido se espera: una playlist entera no debe lanzar cientos de inicios de sesión.
    if (Date.now() - this.loginFailedAt < 300000 || !await fs.access(bin, fs.constants.X_OK).then(() => true, () => false)) throw new Error(SESSION_EXPIRED);
    // issued_at a 0 obliga a beatportdl a renovar aunque la sesión parezca vigente.
    await fs.writeFile(file, JSON.stringify({...old, issued_at: 0}), {mode: 0o600});
    await new Promise(resolve => execFile(bin, {cwd: dir, timeout: 60000}, () => resolve()).stdin.on('error', () => {}).end('wave\n'));
    const next = await this.readCredentials();
    if (next.access_token !== old.access_token && fresh(next)) { this.unsaved = null; return next; }
    this.loginFailedAt = Date.now();
    throw new Error(SESSION_EXPIRED);
  }
  async api(endpoint, params = {}, {method = 'GET', body} = {}) {
    const url = new URL(endpoint, API); for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
    let rejected;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.token(rejected);
      const headers = {Authorization: 'Bearer ' + token, Accept: 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})};
      const {response, data} = await this.request(url.href, {method, headers, body: body ? JSON.stringify(body) : undefined}, method === 'GET');
      if (response.status === 401) { rejected = token; continue; }
      if (response.status === 404) throw new Error('Beatport no encuentra este contenido (puede ser privado o haberse retirado).');
      if (!response.ok) throw new Error(`Beatport respondió con un error (${response.status})${typeof data?.detail === 'string' ? ': ' + data.detail : ''}.`);
      return data;
    }
    throw new Error(SESSION_EXPIRED);
  }

  track(raw) {
    const t = raw?.track && raw.position !== undefined ? raw.track : raw;
    if (!t?.id) return null;
    if (t.sample_url) this.samples.set(String(t.id), t.sample_url);
    const key = t.key ? `${t.key.camelot_number}${t.key.camelot_letter}` : '';
    const image = t.release?.image?.dynamic_uri?.replace('{w}x{h}', '250x250') || t.image?.dynamic_uri?.replace('{w}x{h}', '250x250') || '';
    if (image) this.images.set(String(t.id), image);
    const artists = (t.artists || []).map(a => a.name), remixers = (t.remixers || []).map(a => a.name);
    return {
      id: t.id, title: t.name || '', mix: t.mix_name || '', artists, remixers, bpm: t.bpm || 0, camelot: key, keyName: t.key?.name || '',
      genre: t.genre?.name || '', subGenre: t.sub_genre?.name || '', length: t.length_ms || 0, sample: Boolean(t.sample_url), image,
      release: t.release ? {id: t.release.id, name: t.release.name} : null, label: t.release?.label?.name || '', isrc: t.isrc || '',
      date: t.new_release_date || t.publish_date || '', url: `https://www.beatport.com/track/${t.slug || 'track'}/${t.id}`,
      available: t.available_worldwide !== false && t.is_available_for_streaming !== false,
    };
  }
  collection(kind, raw) {
    if (!raw?.id) return null;
    const image = (raw.image?.dynamic_uri || raw.release?.image?.dynamic_uri || '').replace('{w}x{h}', '250x250');
    const by = kind === 'charts' ? raw.person?.owner_name || raw.dj_name || '' : kind === 'releases' ? (raw.artists || []).map(a => a.name).join(', ') : '';
    return {type: kind, id: raw.id, name: raw.name || '', by, count: raw.track_count ?? raw.tracks_count ?? null, image, label: raw.label?.name || '', date: raw.new_release_date || raw.publish_date || ''};
  }
  async search(query, type = 'tracks') {
    // Sin caracteres de control ni espacios repetidos, que suelen venir al pegar.
    const q = String(query || '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 200).toWellFormed(); if (q.length < 2) throw new Error('Escribe al menos dos caracteres.');
    if (!['tracks', 'releases', 'charts', 'artists', 'labels'].includes(type)) type = 'tracks';
    const data = await this.api('catalog/search/', {q, type, per_page: 50});
    if (!Array.isArray(data?.[type])) throw new Error('Beatport ha respondido algo que Wave no entiende.');
    if (type === 'tracks') return {type, items: data.tracks.map(t => this.track(t)).filter(Boolean)};
    return {type, items: data[type].map(item => this.collection(type, item)).filter(Boolean)};
  }
  async myPlaylists() {
    const data = await this.api('my/playlists/', {per_page: 100});
    return (data.results || []).map(item => this.collection('playlists', item)).filter(Boolean);
  }
  // Crea una playlist en la cuenta de Beatport y añade las canciones en lotes, sin duplicados.
  async createPlaylist(name, trackIds) {
    const title = String(name || '').trim().slice(0, 100); if (!title) throw new Error('Ponle un nombre a la playlist.');
    const ids = [...new Set((trackIds || []).map(Number).filter(Number.isInteger))]; if (!ids.length) throw new Error('No hay canciones para añadir.');
    const playlist = await this.api('my/playlists/', {}, {method: 'POST', body: {name: title}});
    if (!playlist?.id) throw new Error('Beatport no devolvió la playlist creada.');
    for (let i = 0; i < ids.length; i += 100) await this.api(`my/playlists/${playlist.id}/tracks/bulk/`, {}, {method: 'POST', body: {track_ids: ids.slice(i, i + 100)}});
    return {id: playlist.id, name: playlist.name || title, count: ids.length, url: `https://www.beatport.com/library/playlists/${playlist.id}`};
  }
  // Canciones de un enlace o colección: track, release, chart, playlist, artist, label o top 100 de género.
  async contents(target) {
    const ref = typeof target === 'string' ? parseBeatportUrl(target) : target;
    if (!ref || !['tracks', 'releases', 'charts', 'playlists', 'artists', 'labels', 'genres'].includes(ref.type)) throw new Error('Enlace de Beatport no reconocido.');
    if (ref.type === 'tracks') { const t = this.track(await this.api(`catalog/tracks/${ref.id}/`)); return {title: t ? `${t.artists.join(', ')} – ${t.title}` : 'Canción', kind: 'Canción', tracks: t ? [t] : []}; }
    const meta = ref.type === 'genres' ? await this.api(`catalog/genres/${ref.id}/`).catch(() => ({})) : await this.api(`catalog/${ref.type}/${ref.id}/`).catch(() => ({}));
    const endpoint = ref.type === 'genres' ? `catalog/genres/${ref.id}/top/100/` : `catalog/${ref.type}/${ref.id}/tracks/`;
    const tracks = []; let page = 1;
    while (tracks.length < 500) {
      const data = await this.api(endpoint, {page, per_page: 100});
      const list = Array.isArray(data) ? data : data.results || [];
      tracks.push(...list.map(item => this.track(item)).filter(Boolean));
      if (Array.isArray(data) || !data.next || !list.length) break; page++;
    }
    const kinds = {releases: 'Lanzamiento', charts: 'Chart', playlists: 'Playlist', artists: 'Artista', labels: 'Sello', genres: 'Top 100'};
    return {title: meta.name || kinds[ref.type], kind: kinds[ref.type], tracks};
  }
  sampleUrl(id) {
    const url = this.samples.get(String(id)); if (!url) return null;
    try { return SAMPLE_HOSTS.has(new URL(url).hostname) ? url : null; } catch { return null; }
  }
}

// Marca como «ya la tienes» las canciones cuyo nombre normalizado coincide con un archivo existente.
async function ownedMatcher(folders) {
  const names = [];
  async function walk(dir, depth = 0) {
    if (depth > 4) return; let entries; try { entries = await fs.readdir(dir, {withFileTypes: true}); } catch { return; }
    for (const entry of entries) { if (entry.name.startsWith('.')) continue; const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1); else if (/\.(mp3|flac|wav|aiff?|m4a|ogg)$/i.test(entry.name)) names.push(normalizeName(entry.name)); }
  }
  for (const folder of folders) if (folder) await walk(folder);
  const set = new Set(names);
  return track => {
    const title = normalizeName(`${track.title} ${track.mix}`), plain = normalizeName(track.title), artists = normalizeName((track.artists || []).join(' '));
    const full = normalizeName(`${(track.artists || []).join(', ')} - ${track.title} (${track.mix})`);
    if (set.has(full)) return true;
    const wanted = title || plain; // un título sin letras latinas queda vacío y coincidiría con todo
    return Boolean(wanted) && names.some(name => name.includes(wanted) && (!artists || artists.split(' ').some(word => word.length > 2 && name.includes(word))));
  };
}

module.exports = {BeatportClient, parseBeatportUrl, normalizeName, ownedMatcher, SAMPLE_HOSTS};
