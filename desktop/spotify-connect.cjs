// Spotify en el reproductor de Wave mediante Spotify Connect.
// La cuenta se conecta con Authorization Code + PKCE (flujo para apps de escritorio, sin secreto).
// La sesión se guarda cifrada con safeStorage (llavero de macOS) y nunca llega a la interfaz.
// El sonido lo reproduce un dispositivo de Spotify (la app del Mac o un altavoz); Wave lo controla.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const PORT = 43821;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing', 'playlist-read-private', 'playlist-read-collaborative', 'user-library-read', 'user-read-private'].join(' ');
const b64url = buffer => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class SpotifyConnect {
  constructor({userData, config, saveConfig, openExternal, fetch, safeStorage}) {
    Object.assign(this, {config, saveConfig, openExternal, fetch, safeStorage});
    this.sessionPath = path.join(userData, 'spotify-session.bin'); this.session = null; this.pending = null; this.refreshing = null;
  }
  get clientId() { return this.config().spotifyClientId || ''; }
  async setClientId(value) {
    const id = String(value || '').trim();
    if (!/^[a-f0-9]{32}$/i.test(id)) throw new Error('El Client ID de Spotify tiene 32 caracteres (letras a-f y números).');
    this.config().spotifyClientId = id; await this.saveConfig(); return this.status();
  }
  async load() {
    if (this.session) return this.session;
    try { const raw = await fs.readFile(this.sessionPath); this.session = JSON.parse(this.safeStorage.decryptString(raw)); } catch { this.session = null; }
    return this.session;
  }
  async store(session) {
    this.session = session;
    if (!this.safeStorage.isEncryptionAvailable()) throw new Error('El llavero de macOS no está disponible para guardar la sesión de Spotify.');
    const temp = this.sessionPath + '.tmp'; await fs.writeFile(temp, this.safeStorage.encryptString(JSON.stringify(session)), {mode: 0o600}); await fs.rename(temp, this.sessionPath);
  }
  async status() {
    const session = await this.load();
    return {clientId: Boolean(this.clientId), redirect: REDIRECT, connected: Boolean(session?.refresh_token), user: session?.user || null, product: session?.product || null};
  }
  async disconnect() { this.session = null; await fs.rm(this.sessionPath, {force: true}); return this.status(); }

  // Abre la página de autorización de Spotify en el navegador y espera la vuelta en 127.0.0.1.
  async connect() {
    if (!this.clientId) throw new Error('Falta el Client ID de tu app de Spotify.');
    if (this.pending) return this.pending;
    const verifier = b64url(crypto.randomBytes(64)), challenge = b64url(crypto.createHash('sha256').update(verifier).digest()), state = b64url(crypto.randomBytes(16));
    this.pending = new Promise((resolve, reject) => {
      const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, REDIRECT);
        if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
        const done = (ok, text) => { res.writeHead(ok ? 200 : 400, {'Content-Type': 'text/html; charset=utf-8'}); res.end(`<!doctype html><meta charset="utf-8"><title>Wave</title><body style="font:16px -apple-system;padding:48px;color:#2f3437;background:#f7f6f3"><h1 style="font-weight:600">${ok ? 'Spotify conectado' : 'No se pudo conectar'}</h1><p>${text}</p></body>`); };
        try {
          if (url.searchParams.get('state') !== state) throw new Error('La respuesta de Spotify no corresponde a esta conexión.');
          if (url.searchParams.get('error')) throw new Error(url.searchParams.get('error') === 'access_denied' ? 'Has cancelado la autorización.' : `Spotify respondió: ${url.searchParams.get('error')}`);
          const body = new URLSearchParams({grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: REDIRECT, client_id: this.clientId, code_verifier: verifier});
          const response = await this.fetch('https://accounts.spotify.com/api/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body, signal: AbortSignal.timeout(20000)});
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error_description || 'Spotify no aceptó la autorización. Revisa que la Redirect URI de tu app sea ' + REDIRECT);
          const session = {access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + (data.expires_in - 60) * 1000};
          this.session = session;
          const me = await this.api('GET', 'me').catch(() => null);
          await this.store({...session, user: me?.display_name || me?.id || null, product: me?.product || null});
          done(true, 'Ya puedes volver a Wave.'); resolve(await this.status());
        } catch (error) { done(false, error.message); reject(error); }
        finally { setTimeout(() => server.close(), 500); }
      });
      server.on('error', error => reject(error.code === 'EADDRINUSE' ? new Error(`El puerto ${PORT} está ocupado. Cierra la otra conexión y vuelve a intentarlo.`) : error));
      server.listen(PORT, '127.0.0.1', () => {
        const auth = new URL('https://accounts.spotify.com/authorize');
        auth.search = new URLSearchParams({client_id: this.clientId, response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state}).toString();
        this.openExternal(auth.href);
      });
      setTimeout(() => { server.close(); reject(new Error('No se completó la conexión con Spotify en 3 minutos.')); }, 180000).unref();
    }).finally(() => { this.pending = null; });
    return this.pending;
  }
  async token() {
    const session = await this.load(); if (!session?.refresh_token) throw Object.assign(new Error('Conecta tu cuenta de Spotify en la sección Spotify.'), {code: 'not_connected'});
    if (session.access_token && session.expires_at > Date.now()) return session.access_token;
    if (!this.refreshing) this.refreshing = (async () => {
      const body = new URLSearchParams({grant_type: 'refresh_token', refresh_token: session.refresh_token, client_id: this.clientId});
      const response = await this.fetch('https://accounts.spotify.com/api/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body, signal: AbortSignal.timeout(20000)});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { await this.disconnect(); throw new Error('La sesión de Spotify ha caducado. Vuelve a conectar tu cuenta.'); }
      await this.store({...session, access_token: data.access_token, refresh_token: data.refresh_token || session.refresh_token, expires_at: Date.now() + (data.expires_in - 60) * 1000});
      return data.access_token;
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }
  async api(method, endpoint, body) {
    const url = new URL(endpoint, 'https://api.spotify.com/v1/');
    const response = await this.fetch(url.href, {method, headers: {Authorization: 'Bearer ' + await this.token(), ...(body ? {'Content-Type': 'application/json'} : {})}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000)});
    if (response.status === 204 || response.status === 202) return null;
    const data = await response.json().catch(() => null);
    if (response.status === 403 && /premium/i.test(JSON.stringify(data || ''))) throw Object.assign(new Error('Reproducir desde Wave necesita Spotify Premium.'), {code: 'premium'});
    if (response.status === 404 && /device/i.test(JSON.stringify(data || ''))) throw Object.assign(new Error('No hay ningún dispositivo de Spotify activo. Abre Spotify en el Mac o en un altavoz.'), {code: 'no_device'});
    if (response.status === 429) throw new Error('Spotify está limitando las peticiones. Espera unos segundos.');
    if (!response.ok) throw new Error(data?.error?.message ? `Spotify: ${data.error.message}` : `Spotify respondió con un error (${response.status}).`);
    return data;
  }

  async devices() { const data = await this.api('GET', 'me/player/devices'); return (data?.devices || []).map(d => ({id: d.id, name: d.name, type: d.type, active: d.is_active, volume: d.volume_percent, restricted: d.is_restricted})); }
  async state() {
    const data = await this.api('GET', 'me/player?additional_types=track'); if (!data) return null;
    const item = data.item;
    return {playing: data.is_playing, progress: data.progress_ms || 0, shuffle: data.shuffle_state, repeat: data.repeat_state, device: data.device ? {id: data.device.id, name: data.device.name, volume: data.device.volume_percent} : null,
      track: item ? {id: item.id, uri: item.uri, name: item.name, artist: (item.artists || []).map(a => a.name).join(', '), album: item.album?.name || '', duration: item.duration_ms || 0, cover: item.album?.images?.find(i => i.width <= 300)?.url || item.album?.images?.[0]?.url || ''} : null};
  }
  async play({uris, contextUri, offset, deviceId} = {}) {
    const body = {}; if (Array.isArray(uris)) body.uris = uris.filter(u => /^spotify:track:[A-Za-z0-9]+$/.test(u)).slice(0, 100);
    if (contextUri) { if (!/^spotify:(playlist|album|artist):[A-Za-z0-9]+$/.test(contextUri)) throw new Error('Contenido de Spotify no válido.'); body.context_uri = contextUri; }
    if (offset !== undefined) body.offset = typeof offset === 'number' ? {position: offset} : {uri: offset};
    return this.api('PUT', 'me/player/play' + (deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''), Object.keys(body).length ? body : undefined);
  }
  async control(action, value) {
    if (action === 'pause') return this.api('PUT', 'me/player/pause');
    if (action === 'resume') return this.api('PUT', 'me/player/play');
    if (action === 'next') return this.api('POST', 'me/player/next');
    if (action === 'previous') return this.api('POST', 'me/player/previous');
    if (action === 'seek') return this.api('PUT', `me/player/seek?position_ms=${Math.max(0, Math.round(Number(value) || 0))}`);
    if (action === 'volume') return this.api('PUT', `me/player/volume?volume_percent=${Math.max(0, Math.min(100, Math.round(Number(value) || 0)))}`);
    if (action === 'transfer') return this.api('PUT', 'me/player', {device_ids: [String(value)], play: true});
    throw new Error('Acción de Spotify no válida.');
  }
  async playlists() {
    const data = await this.api('GET', 'me/playlists?limit=50');
    return (data?.items || []).filter(Boolean).map(p => ({id: p.id, uri: p.uri, name: p.name, owner: p.owner?.display_name || '', count: p.tracks?.total ?? p.items?.total ?? null, cover: p.images?.[0]?.url || ''}));
  }
}

module.exports = {SpotifyConnect, REDIRECT};
