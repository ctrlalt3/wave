// «Pasar a Beatport»: lee una playlist de Spotify o SoundCloud y busca cada canción en Beatport.
// Spotify: con la cuenta conectada usa la API (playlist completa); sin ella, la página pública del reproductor embebido.
// SoundCloud: yt-dlp con metadatos completos, en varios procesos a la vez (la vista plana solo trae IDs).
const {execFile} = require('node:child_process');
const {normalizeName} = require('./beatport-client.cjs');

function parseSource(value) {
  let url; try { url = new URL(String(value).trim()); } catch { return null; }
  if (url.protocol === 'spotify:') { const [type, id] = url.pathname.split(':'); return /^(playlist|album|track)$/.test(type) && /^[A-Za-z0-9]+$/.test(id || '') ? {service: 'spotify', type, id} : null; }
  if (/(^|\.)spotify\.com$/i.test(url.hostname)) {
    const parts = url.pathname.split('/').filter(Boolean).filter(part => !/^intl-/.test(part) && part !== 'embed');
    if (/^(playlist|album|track)$/.test(parts[0]) && /^[A-Za-z0-9]+$/.test(parts[1] || '')) return {service: 'spotify', type: parts[0], id: parts[1]};
    return null;
  }
  if (/(^|\.)(soundcloud\.com|on\.soundcloud\.com)$/i.test(url.hostname)) return {service: 'soundcloud', url: url.href};
  return null;
}

// «Title - Extended Mix», «Title (X Remix) [Free DL]» → título base y versión.
const JUNK = /\b(free\s*(dl|download)|out now|premiere|original mix|remaster(ed)?( \d{4})?|radio edit)\b/gi;
function splitTitle(raw) {
  let title = String(raw || '').replace(/[[(【]\s*(free|out now|premiere|ft\.?|feat\.?)[^\])】]*[\])】]/gi, ' ');
  const mixes = [];
  title = title.replace(/[([]([^)\]]*(mix|remix|edit|rework|dub|version|bootleg|flip|vip)[^)\]]*)[)\]]/gi, (_m, inner) => { mixes.push(inner); return ' '; });
  const dash = / [-–—] ([^-–—]*(mix|remix|edit|rework|dub|version|bootleg|flip|vip|sped up|slowed|remaster(ed)?[^-–—]*))$/i.exec(title);
  if (dash) { mixes.push(dash[1]); title = title.slice(0, dash.index); }
  title = title.replace(/\s+(feat|ft|featuring)\.?\s.+$/i, '').replace(/[([][^)\]]*[)\]]/g, ' ').replace(JUNK, ' ').replace(/^[\s"'“”\-–—]+|[\s"'“”\-–—]+$/g, '').replace(/\s+/g, ' ').trim();
  return {title, mix: mixes.join(' ').replace(JUNK, ' ').replace(/\s+/g, ' ').trim()};
}
// SoundCloud: casi siempre «Artista - Título»; si no, el artista es quien sube la canción.
function soundcloudTrack(item, index) {
  // Quita prefijos de catálogo («INF032 - ») y de promoción («PREMIERE:», «FREE DL |»).
  const raw = String(item.title || '').replace(/^\s*(premiere|free\s*(dl|download)|out now)\s*[:|\-–—]\s*/i, '').replace(/^[A-Z]{2,6}\d{2,5}\s+[-–—]\s+/, '');
  // «Artista - Título» o «Artista "Título" (Remix)».
  const quoted = /^([^"“]+?)\s+["“]([^"”]+)["”](.*)$/.exec(raw);
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(raw) || (quoted && [raw, quoted[1], quoted[2] + quoted[3]]);
  const credited = item.artist ? String(item.artist).split(/\s*[,，]\s*/).filter(Boolean) : [];
  const artists = dash ? dash[1].split(/\s*(?:,|&| x | vs\.? )\s*/i).filter(Boolean) : credited.length ? credited : item.uploader ? [item.uploader] : [];
  const {title, mix} = splitTitle(dash ? dash[2] : raw);
  return {key: 'sc' + index, title, mix, artists, length: Math.round((item.duration || 0) * 1000), original: `${item.uploader || ''} — ${item.title || ''}`.replace(/^ — /, ''), url: item.webpage_url || item.url || ''};
}
function spotifyTrack(raw, index) {
  const t = raw?.item || raw?.track || raw; if (!t?.name && !t?.title) return null;
  const artists = t.artists ? t.artists.map(a => a.name) : String(t.subtitle || '').split(/,\s*/).map(s => s.replace(/\u00a0/g, ' ').trim()).filter(Boolean);
  const {title, mix} = splitTitle(t.name || t.title);
  return {key: 'sp' + index, title, mix, artists, length: t.duration_ms || t.duration || 0, original: `${artists.join(', ')} – ${t.name || t.title}`, url: t.external_urls?.spotify || (t.uri ? `https://open.spotify.com/track/${t.uri.split(':').pop()}` : '')};
}

async function readSpotify(ref, {spotifyConnect, fetch}) {
  const status = await spotifyConnect.status().catch(() => ({}));
  if (status.connected) {
    try {
      if (ref.type === 'track') { const t = await spotifyConnect.api('GET', `tracks/${ref.id}`); return {title: t.name, image: t.album?.images?.[0]?.url || '', tracks: [spotifyTrack(t, 0)]}; }
      const meta = await spotifyConnect.api('GET', `${ref.type}s/${ref.id}?fields=name,images,owner(display_name)`);
      const items = [];
      // Desde 2026 la API sirve las canciones de una playlist en /items; las apps antiguas aún responden en /tracks.
      let next = ref.type === 'album' ? `albums/${ref.id}/tracks?limit=50` : `playlists/${ref.id}/items?limit=100`;
      for (let page = 0; next && page < 30; page++) {
        let data;
        try { data = await spotifyConnect.api('GET', next); }
        catch (error) { if (page === 0 && ref.type === 'playlist' && next.includes('/items')) { next = `playlists/${ref.id}/tracks?limit=100`; data = await spotifyConnect.api('GET', next); } else throw error; }
        items.push(...(data?.items || [])); next = data?.next ? data.next.replace('https://api.spotify.com/v1/', '') : null;
      }
      const tracks = items.map(spotifyTrack).filter(Boolean);
      if (tracks.length) return {title: meta?.name || 'Spotify', by: meta?.owner?.display_name || '', image: meta?.images?.[0]?.url || '', tracks};
    } catch (error) { if (error.code === 'not_connected') throw error; /* playlist ajena o restringida: se prueba la página pública */ }
  }
  const response = await fetch(`https://open.spotify.com/embed/${ref.type}/${ref.id}`, {headers: {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 'Accept-Language': 'es-ES,es;q=0.9'}, signal: AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error(response.status === 404 ? 'Spotify no encuentra esta playlist (puede ser privada).' : `Spotify respondió con un error (${response.status}).`);
  const html = await response.text();
  const json = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  const entity = json ? JSON.parse(json[1])?.props?.pageProps?.state?.data?.entity : null;
  if (!entity) throw new Error('No se pudo leer esta playlist de Spotify. Si es privada, conecta tu cuenta en la sección Spotify.');
  const list = entity.trackList?.length ? entity.trackList : ref.type === 'track' ? [entity] : [];
  return {title: entity.name || entity.title || 'Spotify', by: entity.subtitle || '', image: entity.coverArt?.sources?.[0]?.url || '', tracks: list.map(spotifyTrack).filter(Boolean),
    partial: !status.connected && ref.type !== 'track' && list.length >= 100};
}

function ytdlp(bin, args, signal, timeout = 180000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, {maxBuffer: 256 * 1024 * 1024, timeout, signal}, (error, stdout, stderr) => {
      if (error && !stdout) reject(new Error((String(stderr).trim().split('\n').pop() || error.message).replace(/^ERROR:\s*/, '').slice(0, 300))); else resolve(stdout);
    });
  });
}
async function readSoundcloud(ref, {ytdlpPath, signal, onProgress}) {
  if (!ytdlpPath) throw new Error('Falta yt-dlp para leer playlists de SoundCloud (brew install yt-dlp).');
  const flat = JSON.parse(await ytdlp(ytdlpPath, ['--flat-playlist', '-J', '--no-warnings', ref.url], signal, 60000) || '{}');
  const total = flat._type === 'playlist' ? Math.min((flat.entries || []).length, 1000) : 1;
  const items = [];
  if (flat._type !== 'playlist') items.push(flat);
  else {
    // Tramos de la playlist en paralelo; cada proceso lee los metadatos completos de sus canciones.
    const size = Math.max(10, Math.ceil(total / 8)), ranges = [];
    for (let start = 1; start <= total; start += size) ranges.push([start, Math.min(total, start + size - 1)]);
    await Promise.all(ranges.map(async ([a, b]) => {
      const out = await ytdlp(ytdlpPath, ['-j', '--skip-download', '--ignore-errors', '--no-warnings', '--playlist-items', `${a}-${b}`, ref.url], signal).catch(() => '');
      for (const line of out.split('\n')) { if (!line.trim()) continue; try { const item = JSON.parse(line); items.push(item); } catch {} }
      onProgress?.({read: items.length, total});
    }));
    items.sort((x, y) => (x.playlist_index || 0) - (y.playlist_index || 0));
  }
  if (signal?.aborted) throw Object.assign(new Error('Lectura cancelada.'), {name: 'AbortError'});
  const tracks = items.map((item, i) => soundcloudTrack(item, item.playlist_index || i + 1)).filter(t => t.title);
  return {title: flat.title || items[0]?.playlist_title || 'SoundCloud', by: flat.uploader || items[0]?.playlist_uploader || '', image: items[0]?.thumbnail || '', tracks, unavailable: Math.max(0, total - tracks.length)};
}

async function readSource(url, deps) {
  const ref = parseSource(url);
  if (!ref) throw new Error('Pega un enlace de una playlist, álbum o canción de Spotify o SoundCloud.');
  if (ref.service === 'spotify') return {service: 'Spotify', ...(await readSpotify(ref, deps))};
  return {service: 'SoundCloud', ...(await readSoundcloud(ref, deps))};
}

// ---------- búsqueda de coincidencias ----------
const words = value => normalizeName(value).split(' ').filter(word => word.length > 1 || /\d/.test(word));
const compact = value => normalizeName(value).replace(/ /g, '');
function overlap(a, b) { const A = new Set(words(a)), B = new Set(words(b)); if (!A.size || !B.size) return 0; let common = 0; for (const word of A) if (B.has(word)) common++; return common / Math.max(A.size, B.size); }
// Título: igual sin espacios («Babyboomer»), o el de Beatport contenido entero en el original (que suele traer ruido).
function titleSimilarity(source, raw) {
  // También sin paréntesis: «Feel 4 U (feat. Saint Monet)», «Without Me (Nobody)».
  return Math.max(...[raw, raw.replace(/\s*[([][^)\]]*[)\]]/g, '')].map(candidate => {
    if (compact(source) && compact(source) === compact(candidate)) return 1;
    const theirs = [...new Set(words(candidate))], own = new Set(words(source));
    const contained = theirs.length >= 2 && theirs.every(word => own.has(word)) ? 0.92 : 0;
    return Math.max(overlap(source, candidate), contained);
  }));
}
function artistSimilarity(names, candidate) {
  const all = [...candidate.artists, ...candidate.remixers || []], theirs = new Set(words(all.join(' '))), joined = all.map(compact);
  return Math.max(0, ...names.map(name => {
    if (joined.includes(compact(name))) return 1; // «ASYS» = «A*S*Y*S»
    const own = words(name); return own.length ? own.filter(word => theirs.has(word)).length / own.length : 0;
  }));
}
const REMIX = /\b(remix|rework|edit|dub|bootleg|flip|vip|mashup)\b/i;
const GENERIC = /\b(remix|rework|edit|dub|bootleg|flip|vip|mashup|extended|original|club|radio|mix|version|hard|techno|ht|schranz|hardstyle|rave|free|dl|download|the)\b/gi;
function score(source, raw) {
  // Beatport a veces deja la versión en el título: «Paro Hour (Luciid VIP)» + «Original Mix».
  const inTitle = /[([]([^)\]]*)[)\]]/.exec(raw.title)?.[1] || '';
  const candidate = REMIX.test(inTitle) ? {...raw, title: raw.title.replace(/\s*[([][^)\]]*[)\]]/, ''), mix: `${inTitle} ${raw.mix}`} : raw;
  const title = titleSimilarity(source.title, candidate.title);
  const artist = source.artists.length ? artistSimilarity(source.artists, candidate) : 0.5;
  let version = REMIX.test(candidate.mix) ? 0 : /extended/i.test(candidate.mix) ? 1 : 0.85, cap = 1;
  if (REMIX.test(source.mix)) {
    // Un remix o edit solo vale si en Beatport es del mismo remixer; si no, es otra pista.
    const remixer = source.mix.replace(GENERIC, ' ').trim();
    const same = remixer ? overlap(remixer, `${candidate.mix.replace(GENERIC, ' ')} ${(candidate.remixers || []).join(' ')}`) > 0 || artistSimilarity([remixer], {artists: [], remixers: candidate.remixers || []}) > 0.5 : REMIX.test(candidate.mix);
    version = same && REMIX.test(candidate.mix) ? 1 : 0; if (!version) cap = 0.55;
  }
  if (!artist) cap = Math.min(cap, 0.5); // mismo título, otro artista: solo una sugerencia
  if (title < 0.6) cap = Math.min(cap, 0.5); // mismo artista, otra canción
  return Math.round(Math.min(cap, 0.55 * title + 0.33 * artist + 0.12 * version) * 100) / 100;
}
const confidence = value => value >= 0.82 ? 'alta' : value >= 0.62 ? 'media' : 'baja';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findOnBeatport(beatport, source, signal) {
  const artist = source.artists[0] || '';
  const queries = [...new Set([`${artist} ${source.title} ${source.mix}`, `${artist} ${source.title}`, source.title].map(q => q.replace(/\s+/g, ' ').trim()).filter(q => q.length > 1))];
  const seen = new Map();
  for (const query of queries) {
    if (signal?.aborted) break;
    let items = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      try { items = (await beatport.search(query, 'tracks')).items; break; }
      catch (error) { if (/limitando/.test(error.message) && attempt < 2) { await sleep(1500 * (attempt + 1)); continue; } throw error; }
    }
    for (const item of items.slice(0, 25)) if (!seen.has(item.id)) seen.set(item.id, {...item, score: score(source, item)});
    const best = Math.max(0, ...[...seen.values()].map(c => c.score));
    if (best >= 0.82) break;
  }
  const candidates = [...seen.values()].sort((a, b) => b.score - a.score).slice(0, 6);
  // Con 0,5 o menos (otro artista u otra canción) no hay coincidencia: quedan solo como sugerencias.
  const best = candidates[0] && candidates[0].score > 0.5 ? candidates[0] : null;
  return {match: best, confidence: best ? confidence(best.score) : null, candidates};
}

async function matchAll(beatport, tracks, {signal, onItem, concurrency = 5} = {}) {
  const results = new Array(tracks.length); let next = 0;
  async function worker() {
    while (next < tracks.length && !signal?.aborted) {
      const index = next++;
      try { results[index] = {key: tracks[index].key, ...(await findOnBeatport(beatport, tracks[index], signal))}; }
      catch (error) { results[index] = {key: tracks[index].key, match: null, candidates: [], error: error.message}; }
      onItem?.(index, results[index]);
    }
  }
  await Promise.all(Array.from({length: Math.min(concurrency, tracks.length)}, worker));
  return {results, cancelled: Boolean(signal?.aborted)};
}

module.exports = {parseSource, splitTitle, soundcloudTrack, spotifyTrack, readSource, score, findOnBeatport, matchAll};
