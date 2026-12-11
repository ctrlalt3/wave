
## 1.1–1.3 Planificador (backend)
- `sync_scheduler.py` (nuevo) + cambios en `app.py`; tests en `tests/test_sync_scheduler.py`. 144 en verde con `.venv/bin/python -m unittest discover tests` (el `python3` del sistema no tiene flask).
- API para 1.4:
  - `GET /api/sources`: además `last_status`, `last_error`, `failures`, `interval_minutes`, `paused`, `next_sync` (epoch s; 0 = ya; null = pausada/sin fuente), `removed` (archivos «Ya no está en la fuente»). Incluye ligadas sin audio.
  - `GET /api/sources/changes?since=<now anterior>` → `{now, changes:[{folder,ts,new_count,files}], failing:[{folder,error,failures}]}` (failing = 3+ fallos).
  - `PATCH /api/sources/<carpeta>` `{interval_minutes>=15, paused}`.
  - Refrescar ya: `POST /api/playlist/sync {folder_name}` (409 si ya corre).
- `WAVE_SYNC_BACKGROUND=0` apaga el planificador. Al desplegar, las ligadas sin `last_sync` se refrescan enseguida.
- Pendiente: añadir a `.gitignore` `sync_history.json`, `scheduler.lock`, `.wave-sources.lock`.

## 2.1 SoundCloud (backend)
`soundcloud_stream.py`, tests en `tests/test_soundcloud_stream.py`. SoundCloud solo da HLS: el servidor baja la pista a `.wave-stream-cache/` (20 min sin uso, máx. 1 GB) y la sirve con `Range`. Probado contra SoundCloud real (46 min: 4 s). Al desplegar: `yt-dlp` en el Python del servidor y `ffmpeg`.

API para 2.2 (misma auth que el resto):
- `GET /api/soundcloud/search?q=` → `{results:[item]}`; 400 sin q, 502 si falla.
- `GET /api/soundcloud/set/<id>` → `{set:item, tracks:[item]}`; 404.
- item = `{type:"track"|"set"|"user", id, title, uploader, artwork, duration (s), url, available}`.
- `GET /api/soundcloud/stream/<id>` → audio/mp4 con Range (la 1.ª petición tarda unos segundos); 404 `{error:"not_available"}` → saltar a la siguiente.
- «Seguir en el servidor»: `POST /api/playlist/download {url:set.url, folder_name:set.title}`.
- `artwork` es URL externa (`*.sndcdn.com`): revisar CSP.

## 3.1–3.3, 3.5 Spotify (backend)
`spotify_account.py`, tests en `tests/test_spotify_account.py` (165 en verde). Cifrado con `openssl` del sistema. Config: `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI` (`<servidor>/api/spotify/callback`), `SPOTIFY_TOKEN_KEY`. No probado contra Spotify real.

API (exige token de dispositivo; errores `{error,message}`: `not_connected`, `premium`, `no_device`, `rate_limited`):
- `GET|DELETE /api/spotify/account`; `POST /api/spotify/connect` → `{url}`.
- `GET /api/spotify/playlists`, `/playlists/<id>/tracks`, `/saved` (caché 15 min).
- `GET /api/spotify/devices`, `/player`; `POST /api/spotify/player/{play,pause,next,previous,seek,volume,transfer}` con `{device_id,value,uris,context_uri,offset}`.

Pendiente 3.5 en el Mac: pintar `library` (`server`|`possible`|`missing`, `path`), cruzar con la biblioteca local («en este Mac») y botón «Buscar en Beatport» con `beatport_query`.

## 1.4 Panel en el Mac
- Descargas → «Playlists ligadas»: `desktop/ui/linked.js` (también sondea novedades cada 60 s y recarga la biblioteca); IPC `wave:source*` y métodos en `server-client.cjs`.
- Verificado: `npm test` 113/113; wave-debug con Flask (intervalo, pausa, refrescar con error, aviso de 3 nuevas simuladas en `sync_history.json`).
- Humo: pasa completo solo en una copia que ignora la acción `pause` de MediaSession. Tal cual falla en `smoke.cjs:147` porque macOS manda esa pausa durante la prueba (falla igual sin cargar `linked.js`).

## 2.2 y UI de 3.5 en el Mac
- SoundCloud (⌘7): `desktop/ui/soundcloud.js`; audio por `wave-audio://soundcloud/<id>`. La CSP no cambió.
- Spotify → Mis playlists → «Ver canciones»: marcas, «En este Mac», «Buscar en Beatport». El servidor necesita su propia conexión con Spotify (botón «Conectar el servidor»), aparte de la del Mac.
- Verificado: `npm test` 116/116; wave-debug contra Flask con SoundCloud/Spotify simulados (cola, salto de no disponible, posición, seguir set, sin archivos nuevos salvo `.wave-stream-cache/`). Humo completo en verde ignorando la pausa de MediaSession.
- Para 2.3: documentar ambos pasos.

## 2.3 y 3.6 Documentación (2026-12-10)
- README.md: dependencias (`ffmpeg`, `yt-dlp`), Spotify (dos Redirect URI, variables, Premium, conexión del servidor) y SoundCloud/playlists ligadas. desktop/README.md: secciones SoundCloud y Spotify.
- 2.3 marcada: pasos contrastados con el código de la UI, sin abrir la app.
- 3.6 sin marcar: falta conectar con una cuenta real siguiendo solo el README.

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
