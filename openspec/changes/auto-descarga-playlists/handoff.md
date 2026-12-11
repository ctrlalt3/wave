# Handoff

## Fases 1-4 (hechas)

- Respaldo: `soundcloud_match.py` (nuevo; hay que desplegarlo con el resto). `SCDL_BIN` vive ahí.
- `spotify_beatport.run(..., done=None)` devuelve `paths`, `done`, `unmatched`, `partial` y, con lista completa, `removed`. Nuevo `playlist_name`.
- `app.py`: `run_sync` despacha entre `run_spotify_playlist` y `run_scdl_playlist`; alta en `_follow_playlist` desde `/api/download`; `/api/sources` expone `unmatched` y `partial`; los trabajos de refresco se guardan con `_save_job`.
- Mac: `linked.js` muestra «Sin descargar» y el aviso de lista parcial.
- Tests: `tests/test_soundcloud_match.py` (nuevo) y casos en spotify_beatport, sync_scheduler, link_downloads, download_folder y `ui-polling.test.cjs`.

## Verificado

- `.venv/bin/python -m unittest discover tests`: 225 OK (el `python3` del sistema no tiene las dependencias). `npm test`: 123 OK.
- Red real, solo lectura: la página pública de Spotify da la duración; la búsqueda en SoundCloud encuentra una canción conocida; `yt-dlp` lee el nombre de un set.
- `curl` contra Flask local temporal: 401 sin token, alta de playlist de Spotify con su carpeta y fallo registrado sin beatportdl.
- wave-debug con backend Flask y `sources.json` simulado: lista de no encontradas y aviso.

## Sin verificar

- Descarga real con scdl/beatportdl y cuenta de Spotify conectada (tarea 6.2).
- La app instalada en Aplicaciones no se ha recompilado ni se ha desplegado el servidor.

## Fase 5 y 6.1

- Mac: `fidelityBadge` y `columnName` en `app.js`; usados en tabla, columnas, cola y columnas de Sesión; estilo `.fidelity-badge` en `style.css`.
- iOS: etiqueta en `TrackRow` (sin archivos nuevos, no hizo falta XcodeGen).
- Regresión de la web corregida: `/api/download` no liga si la petición lleva `platform` (solo la web lo envía). Test en `tests/test_download_folder.py`.
- `.venv/bin/python -m unittest discover tests`: 226 OK. `npm test`: 123 OK. `xcodebuild` (iOS genérico, sin firma): BUILD SUCCEEDED.
- wave-debug: etiqueta vista en tabla (claro y oscuro), cola, columnas y Sesión con `.wav` y `.FLAC`; el `.mp3` no la lleva.

## Pendiente

- 5.2: mirar la etiqueta en el iPhone 15 Pro, también con texto de accesibilidad y VoiceOver. Los tests de iOS no se han ejecutado.
- 6.2: prueba con cuentas reales (con permiso del usuario).

## Fase 7: «Actualizar ahora»

- iOS: `LinkedPlaylist` y `LinkedPlaylists` en `Downloads.swift`, sección en `DownloadsView.swift` (sin archivos nuevos). Termina cuando cambia `last_sync` en `/api/sources`.
- Web: no enviaba token y las playlists de Spotify daban 401. `sdSyncRequest` en `static/index.html` pide un código, da de alta el navegador (token en `localStorage`) y reintenta. El servidor no cambia. Esto amplía el alcance: la propuesta dejaba `static/` fuera.
- Mac: sin cambios; `linked.js` pone el botón en todas las fuentes y envía el token. Revisado en código, no se ha pulsado en la app.
- `.venv/bin/python -m unittest discover tests`: 229 OK. `npm test`: 126 OK. `xcodebuild build-for-testing` genérico sin firma: OK (tests de iOS compilados, no ejecutados).
- No implementado: pegar un enlace en el Mac no liga la playlist. Haría falta llamar a `POST /api/download` con carpeta `Descargas` desde una opción «Seguir en el servidor» en «Pegar enlaces» (`server-client.cjs`, `main.cjs`, `preload.cjs`, `downloads.js`, un test): unas 40-60 líneas, medio día.

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
