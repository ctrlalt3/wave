# Análisis de mejoras — Wave (2026-12-09)

Auditoría de backend (Flask), desktop (Electron) e iOS (SwiftUI), más el estado previo del sync. Las prioridades de seguridad (fase 0) bloquean el sync por servidor: ver `openspec/changes/server-library-sync/`.


---

# Auditoría backend Wave (app.py, cloud_api.py, desktop_api.py, tests)

Tests: `python3 -m unittest discover tests -v` con el python del sistema falla (no hay flask). En un venv con flask/flask-cors/mutagen/requests: 12 tests, OK (6 cloud_api, 6 like). No hay bridge.py ni systemd/nginx en el repo; solo keepalive.sh y preprocess.sh.

## ALTA

1. **Sin autenticación en casi toda la API** (app.py: todas las rutas salvo /api/remote/play; cloud_api.py:137-270; desktop_api.py:55). Cualquiera que llegue por nginx puede: subir/commitear/deshacer/reubicar ficheros de la biblioteca (`/api/cloud/upload`, `/commit`, `/undo`, `/relocate`), lanzar descargas scdl (`/api/download`, `/api/playlist/*`), borrar/crear playlists, escribir stats/likes, usar la cuota de Spotify. Arreglo: token Bearer compartido (como REMOTE_TOKEN) vía `@app.before_request` para `/api/*` (exento `/` y estáticos), configurado en desktop/iOS; o auth en nginx (auth_basic / header secreto). Mínimo: proteger `/api/cloud/*`, `/api/download`, `/api/playlist/*`, DELETE/POST/PUT.

2. **Traversal en `/api/file/<job_id>/<filename>`** app.py:630-636. `job_id` no se sanea: con `job_id=".."` y `filename=".env"` o `remote_token.txt`, `DOWNLOAD_DIR/../.env` se sirve con `send_file(as_attachment)`. Mitigado solo si nginx normaliza `%2e%2e`; no verificable desde el repo. Arreglo: validar job_id como UUID (`uuid.UUID(job_id)`) o resolver y `is_relative_to(DOWNLOAD_DIR)`; usar `send_from_directory`.

3. **Traversal en `/api/remote/play`** app.py:963-980 (`folder`/`filename` sin sanear, con token) y en `_sanitize_folder_name` app.py:353-357: no filtra `..` ni `.`; `folder_name=".."` hace que `run_scdl_playlist` (app.py:~395) descargue/borre duplicados en BASE_DIR. Arreglo: rechazar nombres que sean `.`/`..` o empiecen por `.`, y comprobar `resolve().is_relative_to(DOWNLOAD_DIR)`.

4. **SSRF + validación de URL débil** app.py:608-617 y 122: `/api/download` valida con `"soundcloud.com" in url` (subcadena); `resolve_soundcloud_url` hace `requests.head` si la URL contiene "on.soundcloud.com" (p.ej. `http://169.254.169.254/?x=on.soundcloud.com`). Además scdl recibe una URL arbitraria. Arreglo: usar `_is_soundcloud_url` (ya existe, hostname exacto) en `/api/download` y dentro de `resolve_soundcloud_url`; verificar esquema https; comprobar que el host final tras redirect también es soundcloud.

5. **Prefijo con `startswith` en vez de `is_relative_to`** app.py:278, 649, 668, 692 (`/music`, `/api/artwork`, `/api/metadata`, batch). `str(target).startswith(str(DOWNLOAD_DIR))` admite hermanos como `downloads-evil/`. Impacto bajo hoy (no hay hermanos), fácil de arreglar; además `/music/` lista directorios y sirve ficheros (incl. symlinks) sin auth. Arreglo: helper único `safe_library_path(rel)` con `is_relative_to` y rechazo de symlinks/dotfiles, usado por todos.

6. **Token remoto**: app.py:939-960. Se compara con `==` (no constante), se acepta en query string (queda en logs de nginx) y se escribe `remote_token.txt` sin chmod 600. Arreglo: `hmac.compare_digest`, solo header, `os.chmod(0o600)`.

7. **Límite de tasa de Spotify roto tras nginx** desktop_api.py:~100 usa `request.remote_addr`, que con nginx es siempre 127.0.0.1: un solo cubo global de 20/min para todos los clientes. Arreglo: `werkzeug.middleware.proxy_fix.ProxyFix(x_for=1)` o leer `X-Real-IP` solo si el peer es localhost. También `credentials()` relee `.env` en cada petición (cachear al arrancar).

## MEDIA

8. **Concurrencia en cloud_api**: `lock` global RLock se mantiene durante la subida completa de hasta 512 MB (cloud_api.py:160-190), y `/manifest` hashea toda la biblioteca bajo el mismo lock (cloud_api.py:112-130, rglob + sha256 de ficheros nuevos). Una subida lenta bloquea manifest, blob, undo y el resto. Arreglo: escribir el temp fuera del lock y tomar el lock solo para el journal; el manifest debe usar la caché (size, mtime) sin lock largo, o un hilo de indexado.

9. **Escrituras JSON no atómicas ni bloqueadas**: playlists (app.py:830-910: `write_text` directo, read-modify-write sin lock), `_save_sources` (app.py:56), `_save_meta_cache` (app.py:84) sin `os.replace`, y `_load_*` tragan excepciones devolviendo `{}` (un fichero corrupto/truncado → se pierde todo en la siguiente escritura). Solo `_save_stats` usa temp+replace. Arreglo: helper `atomic_write_json` compartido (el de cloud_api `atomic`), lock por recurso, y no sobrescribir si el parseo falla.

10. **Rendimiento: escaneos de disco por petición**. `/api/folders` (app.py:192) hace `rglob("*")` + abre ID3 de un fichero por carpeta en cada llamada; `/api/sources` (app.py:505) lee ID3 de pistas hasta hallar portada, por carpeta; `/api/library` (app.py:339) lista todo con stat; `folder_tracks` carga y reescribe todo el `metadata_cache.json` (y `play_stats.json`) por petición; `/api/likes` llama `resolve_cloud_track` 2 veces por clave con relectura de aliases. Arreglo: caché en memoria invalidada por mtime del directorio, caché de portada por carpeta, guardar stats/meta en memoria con volcado diferido.

11. **Descargas sin límites de concurrencia ni limpieza**: cada POST lanza un thread con scdl (hasta 10 min); sin cola ni tope (app.py:501, 582, 617). El dict `jobs` crece indefinidamente (app.py:118); `run_scdl` crea `downloads/<job_id>/` que aparecen como "carpetas" en la biblioteca. `/api/playlist/download` no usa `_syncing_folders` (solo `/sync`), así que se puede duplicar el job de la misma carpeta. `stderr` completo de scdl se devuelve al cliente (`str(e)`) → fuga de rutas. Arreglo: `ThreadPoolExecutor(max_workers=2)`, TTL de jobs, mensajes de error genéricos, mismo guard de sync.

12. **Zip streaming** app.py:292-335: `Path(folder_name).name` rompe carpetas anidadas (las que lista `/api/folders` con rglob); si el cliente corta, el proceso `zip` no se mata (solo `wait()`, puede quedar colgado escribiendo en pipe) y retiene el semáforo; `filename` en Content-Disposition sin escapar (nombre con comillas). Arreglo: resolver ruta con helper seguro, `proc.kill()` en `finally`, `werkzeug.utils`/RFC5987 para filename.

13. **Rangos/streaming**: `serve_music` usa `send_file(conditional=True)` (Range OK) pero `/api/file/...` usa `as_attachment=True` y el comentario asume que nginx sirve los audios; sin `Cache-Control`/ETag explícitos ni `max_age`. `/api/cloud/blob` fuerza `application/octet-stream`. Bajo. Arreglo: confirmar en nginx `location /music/` con `alias`+`sendfile`; añadir `max_age` en send_file.

14. **CORS abierto** app.py:20 `CORS(app)` permite cualquier origen; junto con ausencia de auth, cualquier web visitada por el usuario puede llamar a la API del servidor. Arreglo: `CORS(app, origins=[...])` o desactivarlo (la app Electron/iOS no lo necesita).

15. **Party mode**: sin límites de tamaño/cantidad (crear salas ilimitadas, `members` crece con `client_id` arbitrario, `track_url` sin validar que sea relativa → XSS/redirección en clientes si lo renderizan). `party_request` no exige ser miembro. `/api/party/active` lista todas las salas públicamente. Arreglo: tope de salas/miembros, validar tipos y longitudes, `track_url` solo `/music/...`.

16. **Playlists por usuario**: `<user>` es texto libre (`_safe_name`), cualquiera lee/escribe playlists de otro; `GET` de un usuario inexistente crea la carpeta (`_user_dir` hace mkdir, app.py:793) → creación ilimitada de directorios. `_safe_name` colapsa ids distintos (p.ej. "a b"/"a_b" no, pero "A!"/"A" sí) y pisa playlists existentes en POST (create sobrescribe sin comprobar existencia, app.py:~842). `tracks` no se valida (tipo, tamaño).

## BAJA

17. **Duplicación app.py / app-staging.py**: 746 vs 1168 líneas, ~450 líneas de diff, un solo commit; staging no registra `cloud_api`/`desktop_api`, puerto 5012, y diverge funcionalmente. Arreglo: application factory con config (`STATIC_DIR`, puerto) y un solo código, o eliminar staging y usar rama/entorno.

18. **app.py monolítico (1168 líneas)**: mezcla jobs scdl, biblioteca, stats, playlists, party y remote. Separar en blueprints (`library`, `downloads`, `playlists`, `party`, `remote`) y un módulo `storage` (JSON atómico + locks). Duplicación de `AUDIO_EXTS` (4 definiciones distintas con extensiones diferentes: app.py:189, 341, 394, 622) → una constante.

19. **Ejecución**: `app.run(threaded=True)` (servidor de desarrollo de Werkzeug) en producción, y keepalive.sh lanza `python app.py` por cron comprobando `localhost:5000` mientras la app escucha en 5002 (keepalive.sh:12; app.py:1166 dice "nginx proxy on 5000") → el chequeo siempre falla y reinicia procesos duplicados. PID en /tmp. Arreglo: unidad systemd + gunicorn (`--workers 1 --threads 8`; ojo: estado en memoria de party/jobs impide >1 worker), healthcheck `/api/health` al puerto correcto.

20. **Código muerto/limpieza**: `/api/events` deshabilitado, `user_json` sin usar en `party_poll`, `_dir_entries` solo para listados; `playlist_info` ignora el URL; `metadata_cache` y `stats` se releen enteros en cada petición.

21. **Tests (12, todos pasan, 148 líneas)**: cubren cloud_api y likes. `test_like_endpoint.py` extrae por AST dos funciones de app.py y las ejecuta con mocks (frágil: se rompe si cambian nombres/globales; no importa app.py real). Sin cobertura de: auth/remote token, traversal en `/api/file`, `/music`, `/api/artwork`, sanitización de carpeta, `_is_soundcloud_url`/SSRF, party mode, playlists, jobs scdl (mockear subprocess), desktop_api (state/spotify rate limit; el test de `test_desktop_api.py` que menciona CLAUDE.md está en desktop/test y no corre con unittest de la raíz), zip. Arreglo: `create_app()` factory para importar la app real con tmpdir, y añadir tests de seguridad de rutas primero.

---

# Auditoría desktop/ (solo lectura)
Tests: `npm test` = 26/26 pasan, 0 fallos (436 ms). Revisión por muestreo de main.cjs, preload.cjs, audio-response.cjs, server-client.cjs, spotify-connect.cjs, harmonic.cjs, index.html; no se leyó exhaustivamente cada archivo de UI.

## Lo que ya está bien (no tocar)
contextIsolation:true, nodeIntegration:false, sandbox:true (main.cjs:92); CSP estricta en index.html:3; setWindowOpenHandler deny + will-navigate bloqueado (main.cjs:94); permisos denegados (107); `trusted()` valida sender+frame+URL en cada IPC (61); openExternal con allowlist regex (246, 269); sesión Spotify cifrada con safeStorage (spotify-connect.cjs:33-34); UI sin innerHTML; audioResponse valida Range y destruye stream al abortar; config.json con modo 0600.

## Hallazgos
1. MEDIA - main.cjs:179 / library.cjs:6-9. serverURL acepta http: (cualquier host). Un servidor remoto por HTTP expone cloud API y audio a MITM. Arreglo: exigir https salvo localhost/127.0.0.1/red privada, o avisar en UI.
2. MEDIA - main.cjs:~108-112 handler wave-audio `server`: net.fetch(track.remoteURL) sin tope; si el servidor devuelve redirects sigue a cualquier host. Arreglo: `redirect:'manual'` o verificar que response.url sea del mismo origin que server.base.
3. MEDIA - main.cjs:94 y 246/269/264. `wave:sp-open-app` abre `spotify:` sin validar; ok, pero no hay `will-attach-webview` ni `setWindowOpenHandler` para sub-frames; añadir `app.on('web-contents-created')` que deniegue webview/navigate globalmente (defensa en profundidad).
4. MEDIA - preload.cjs:3. `on()` registra ipcRenderer.on sin devolver unsubscribe ni removeListener; sin recarga no hay fuga, pero cualquier re-registro (ui/app.js:168 y :381 registran onScanProgress dos veces) acumula. Arreglo: devolver `()=>ipcRenderer.removeListener(...)` y consolidar los dos handlers.
5. MEDIA - main.cjs:~129-146 waveform-audio server: acumula hasta 32 MB en partes y copia a otro Uint8Array (2x memoria) y lo manda por IPC; local lee fichero completo. Arreglo: calcular onda en main/worker o submuestrear con Range; bloquear concurrencia (cancelar petición anterior).
6. MEDIA - harmonic.cjs:21,63,71 fs síncrono (accessSync/statSync/readFileSync/existsSync) en main process, llamado desde harmonicStatus (IPC frecuente). Pocos ms, pero con volúmenes lentos/red bloquea. Arreglo: versión async con caché de unos segundos.
7. BAJA - main.cjs:14-16,27 scan(): `config.recentFolders` + saveConfig() en cada escaneo; saveConfig escribe sin temp+rename (spotify-connect sí lo hace); un crash a mitad corrompe settings.json (el catch de arranque lo resetea a {} y pierde ajustes). Arreglo: escribir a .tmp y rename, serializar escrituras.
8. BAJA - main.cjs:~101: arranque con `JSON.parse` fallido -> config={} silencioso, sin copia de seguridad. Guardar settings.json.bak.
9. BAJA - ui/app.js:356 setInterval 15 s syncLikes sin backoff ante error de red; ui/spotify-remote.js:79 intervalo permanente aunque no haya sesión remota. Arreglo: pausar cuando no está activo/visible.
10. BAJA - wave-audio preview (main.cjs ~111) contador global `global.__previewRequests` bajo WAVE_TRACE: ok, pero no hay límite de tamaño/redirect en el fetch de muestras Beatport; mismo arreglo que #2.
11. BAJA - Mantenibilidad: main.cjs mezcla ~40 handlers en una sola función de arranque con líneas de 300+ caracteres (minificadas a mano); preload.cjs lista todo en 4 líneas enormes. Separar `ipc/*.cjs` por dominio (library, cloud, harmonic, spotify) y generar el preload desde una lista.
12. BAJA - Tests: npm test solo corre `*.test.cjs` (7 ficheros). Sin tests unitarios para main.cjs `trusted()`, allowlist de openExternal, handler wave-audio (hosts/métodos), harmonic.cjs, spotify-connect parcial. Los *-real.cjs y test_desktop_api.py quedan fuera de CI. Añadir tests de: regex openExternal (casos de bypass), `serverURL` con http, wave-audio con id inexistente/Range inválido, y un script `npm run test:all`.
13. BAJA - Dependencia: sin `npm audit` en scripts; electron 43.7.7 fijo (bien), añadir revisión periódica.

## Cosas del openspec en curso que parecen faltar
- fix-freezes-local-folder: no cubre el fs síncrono de harmonic.cjs (#6) ni la doble copia de memoria de la onda (#5).
- beatport-search-preview: añadir límite/redirect en el fetch de muestras (#2/#10).

---

# Auditoría iOS (ios/) — hallazgos priorizados
Base: iOS 17, SwiftUI + Combine/ObservableObject, SWIFT_VERSION 5.0 (project.yml:5-6), ~6000 líneas Swift, 62 tests.
Rutas relativas a /Users/tulopetas/wave/ios/. Nota: el cliente NO tiene tokens/autenticación (ver #11), así que "Keychain" no aplica hoy.

## ALTA

1. **Biblioteca completa re-hasheada (SHA256 de todos los audios) en cada arranque** — Wave/LocalLibrary.swift:105-111 (`repairDuplicates` llamado desde `load()` :246), también :138-142 (`importFiles`) y :371 (`publishCloud`).
   Problema: `fingerprint()` lee cada archivo entero en cada launch/import/publicación. Impacto: GBs de I/O, batería, `ready` tarda minutos con bibliotecas grandes; bloquea la actor de storage. Arreglo: guardar `contentHash` en `LocalSong` al importar (se calcula una vez); dedupe usando el hash guardado; solo recalcular si cambia tamaño/mtime.

2. **`library.json` se reescribe completo por cada canción importada (O(n²))** — LocalLibrary.swift:196-199 (`save(updated)` dentro del bucle) y :275-277 / :309-310 (cada ocultar/reordenar reescribe todo el array).
   Impacto: importar una carpeta de 2000 canciones = 2000 encode+write del JSON entero; además pérdida de actualizaciones si `importFiles` y otra llamada al actor se intercalan (reentrancia en `await asset.load`, :184-193). Arreglo: guardar por lotes (cada N canciones / al final / en `defer`), o migrar a SQLite/SwiftData/GRDB; hacer `LocalLibraryStorage` mantener el estado en memoria como fuente única (el actor debe ser dueño del array, no `LocalLibrary` + `read()` repetidos).

3. **Invalidación masiva de SwiftUI por `WavePlayer` como `@EnvironmentObject` (ObservableObject)** — Wave/WavePlayer.swift:28-79; consumo en DeviceMusicLibrary.swift:124-163, PlayerViews, DiscoverView.
   Problema: `current`, `playing`, `queue`, `error`, `shuffle` son `@Published`; cada cambio re-evalúa TODA vista que observe `player` (listas enteras). En DeviceSongsView:129-138 `visible` filtra+ordena y llama `$0.playable` (crea `PlaybackSong`, concatena strings) por canción en cada `body`; :162 repite `player.current?.id == song.playable.id` por fila. Arreglo: migrar a `@Observable` (target iOS 17, sin coste) con lectura granular; extraer `isActive` por fila (pasar `activeID: String?` como valor); cachear `visible` en `@State`/`.onChange` o precomputar `playableID` en `DeviceSong`; subvistas con `Equatable`.

4. **E/S síncrona y render de imágenes en el MainActor al publicar el widget** — Wave/WidgetPlayback.swift:74-96 y :97-119; `current.didSet` WavePlayer.swift:42-47.
   Problema: cada cambio de pista dispara `loadNowPlayingArtwork` → `publishWidgetSnapshot(force:true)` ×2-3 (+`playing.didSet`, `updateRemoteLike`, `cacheWidgetArtwork`) = escritura de `widget-playback.json` (cola completa, línea 92 se escribe SIEMPRE, incluso solo por `elapsed`), escritura del snapshot, `UIGraphicsImageRenderer`+JPEG, `contentsOfDirectory` con resourceValues por archivo (:113-116) y `WidgetCenter.reloadAllTimelines()` varias veces (presupuesto de WidgetKit limitado). Todo en el hilo principal. Arreglo: coalescer con un único `Task` debounced (≈250 ms) que haga el trabajo en un actor `WidgetPublisher`; escribir la cola solo si cambia (`signature`) y `elapsed` por separado; `reloadTimelines(ofKind:)` en vez de `reloadAllTimelines`; renderizado/limpieza de portadas fuera del main.

5. **Reproducción: reanudación tras interrupción frágil y sin manejo de fallos/stalls** — WavePlayer.swift:99-113, :218-225, :120-125.
   Problemas: (a) `wasPlaying = self.playing` se lee al llegar `.began`, pero el KVO de `timeControlStatus` (:92-98) puede haber puesto `playing=false` antes → nunca se auto-reanuda. Usar una intención explícita (`userWantsPlaying`) en lugar del estado observado, y `AVAudioSessionInterruptionWasSuspendedKey`. (b) Un error en un item no avanza a la siguiente pista ni reintenta; `AVPlayerItemPlaybackStalled` / `mediaServicesWereReset` sin manejar. (c) No se desactiva la sesión ni se limpia `nowPlayingInfo` al terminar la cola (:364-375 `guard let current`). Arreglo: máquina de estados simple (idle/loading/playing/paused/failed) + reintento con backoff para streams remotos + `next()` automático tras fallo.

## MEDIA

6. **Timer de 0.5 s + `updateNowPlaying()` 2×/s** — WavePlayer.swift:82-91 y :377-388. `Timer.publish` sigue disparando en background reproduciendo y reasigna `MPNowPlayingInfoCenter.nowPlayingInfo` (dict completo) constantemente; el sistema extrapola con `PlaybackRate`. Arreglo: `player.addPeriodicTimeObserver` (solo UI en foreground) y actualizar Now Playing solo en eventos (play/pause/seek/cambio de pista); añadir `MPNowPlayingInfoPropertyDefaultPlaybackRate`, `MPMediaItemPropertyMediaType`. Verificar además que `changePlaybackPositionCommand.isEnabled = true` (se añade target en :158 pero nunca se habilita explícitamente; también `skipForward/Backward` si se quieren).

7. **Cloud: sesión de red en primer plano, secuencial, sin progreso ni cancelación** — Wave/CloudLibrary.swift:9-38, 56-72; LocalLibrary.swift:317-346, 359-388.
   - `URLSession.shared` con `upload(fromFile:)`/`download(for:)` se interrumpe al suspender la app; usar `URLSessionConfiguration.background` (o al menos `beginBackgroundTask`) y paralelismo limitado (como ya hace `allContents`).
   - `cloudDownload` mueve cada archivo a `root` antes de guardar `library.json` (:334-346): si falla a mitad, quedan archivos huérfanos y se re-descargan; guardar el manifiesto incremental o limpiar huérfanos.
   - `run {}` no es cancelable (sin botón Cancelar); `Task {}` de los botones no se guarda. Añadir `@State var task: Task<Void,Never>?` y `Task.checkCancellation()` (en `publishCloud` falta).
   - `publishCloud` re-hashea toda la biblioteca (:371) → ver #1.
   - `components.url!`, `URLComponents(...)!` force unwraps (CloudLibrary.swift:11,13).

8. **Red sin reintentos, sin política y con `URLSession.shared`** — Wave/WaveAPI.swift:83-103, :34-45.
   Timeout 25 s para todo (y 300 s para cualquier `api/cloud/*`, incluido `GET manifest` y history); sin reintento/backoff para errores transitorios (`URLError.timedOut/networkConnectionLost/notConnectedToInternet`), sin `waitsForConnectivity`, el mensaje de error colapsa todo en "El servidor no ha devuelto datos de Wave" (:100) y oculta 401/404/500 y errores de red. Arreglo: `URLSessionConfiguration` propia (`waitsForConnectivity`, `timeoutIntervalForResource`, `urlCache` explícita), `enum WaveAPIError` con status/URLError, retry con backoff solo para GET idempotentes. `WaveAPI` debería ser `Sendable` explícito (guarda `URLSession`) y `body: [String: Any]` → `Encodable`.

9. **Escrituras de likes serializadas con la red dentro del lock; sin actualización optimista** — Wave/LibraryPreferences.swift:131-140 (`beginSaving`), :149-167.
   El flag `saving` se mantiene durante `api.setLike` (hasta 25 s ×2 con el fallback de :178-187); bloquea `addFolder/remove/synchronize` y la UI (`LikeButton` muestra spinner hasta que vuelve la red). `beginSaving` es una cola casera con `CheckedContinuation` sin soporte de cancelación y despierta a todos los waiters. Arreglo: actualizar `state` de inmediato (optimista) y reconciliar en una cola de operaciones pendientes persistida (outbox) con rollback; serializar con el propio actor `LibraryPreferencesStorage` (ya es actor) en lugar de `saving`+continuations. `setLike` con "toggle + retry" (WaveAPI.swift:178-187) puede invertir el estado si cambia a la vez desde desktop.

10. **Rendimiento en listas grandes de Música del dispositivo** — Wave/DeviceMusicLibrary.swift:34-43, :55-68.
    `reload()` ejecuta `MPMediaQuery` + mapeo + `sorted(localizedStandardCompare)` de toda la biblioteca de forma síncrona en main (se llama en `.task`, `refreshable` y en cada `scenePhase == .active`, :105-106). `albums`/`artists` son propiedades computadas (agrupan+ordenan) y se recalculan en cada `body`. Arreglo: cargar en `Task.detached` y publicar el resultado; guardar `albums/artists` como `@Published` calculados una vez en `reload()`; no recargar en cada `.active` (usar `MPMediaLibraryDidChange` + `beginGeneratingLibraryChangeNotifications`).

11. **Sin autenticación en la API / URL de servidor personal hardcodeada** — WaveAPI.swift (todo), CloudLibrary.swift:14, SpotifyView.swift:64, PlaylistLibraryView.swift:7.
    Las operaciones de escritura (PUT upload, undo, like, `desktop/state`) van sin token: quien conozca la URL puede modificar/borrar la nube. Además `@AppStorage("wave.server")` tiene defaults distintos (`""` en WaveApp.swift:38/CloudLibrary:41 vs `https://tulopetas.duckdns.org/wave/` en Spotify/Playlist) → comportamiento inconsistente y dominio personal en el código. Arreglo: token Bearer guardado en Keychain (`kSecAttrAccessibleAfterFirstUnlock`, necesario para widgets/background) con `URLSession` delegate/adapter; mover `server` a un único `ServerSettings` (clave y default centralizados).

12. **`ArtworkCache`: miniaturas de 1024 px, sin caché negativa, descargas no cancelables** — Wave/WaveTheme.swift:46-90.
    `kCGImageSourceThumbnailMaxPixelSize: 1024` para filas de 40 pt → 4 MB/imagen, `totalCostLimit` 32 MB = ~8 imágenes (thrash al hacer scroll). Un 404 de portada no se cachea → petición por cada aparición de fila. `Task.detached` no hereda cancelación del `.task` de la vista. Arreglo: pasar el tamaño pedido (`size*scale`) a la clave de caché, caché negativa con TTL, `URLCache`/`URLSession` dedicada con disk cache, `withTaskCancellationHandler`.

13. **`WavePlayer` dios con doble motor (AVPlayer vs MPMusicPlayerController)** — WavePlayer.swift: `current?.mediaItem != nil` aparece ~12 veces (:84, :95, :180, :209, :235, :245, :255, :279, :295, :299, :347, :378); extensión WidgetPlayback.swift añade estado de widget como propiedades sueltas (:30-41).
    Dificulta tests y bugs de sincronización (`syncDevicePlayback` desde timer y notificaciones). Arreglo: protocolo `PlaybackEngine` (AVPlayerEngine / DeviceMusicEngine) + `WidgetSnapshotPublisher` separado; `WavePlayer` solo coordina cola y UI. `WavePlayer.shared` + registro de `MPRemoteCommandCenter` en `init` impide inyectar mocks.

14. **`LocalFolderSummary.build` y `songs(in:)` O(n·profundidad) con comparación localizada en cada mutación** — LocalLibrary.swift:52-66, :227-229, :293-298. Se recalcula en cada `songs` didSet (cada ocultar/importar) en main y `localizedStandardCompare` dentro del bucle interno. Arreglo: comparar solo con `<` sobre una clave precalculada o calcular en el actor; indexar por carpeta (`[String: [LocalSong]]`) una vez.

## BAJA

15. **Concurrencia/Swift 6**: SWIFT_VERSION '5.0' sin `SWIFT_STRICT_CONCURRENCY` (project.yml:5). Activar `complete` y arreglar avisos (closures de `MPRemoteCommand` / KVO `item.observe` en WavePlayer.swift:137-162, :218 no son `@Sendable`-seguros; `Task.detached` capturando no-Sendable en WaveTheme.swift:66, WaveformView.swift:31). `PlaybackSong` contiene `MPMediaItem` (no Sendable) y viaja a `WaveSavedPlaybackSong`.
16. **Acumulación de backups**: `library-before-dedup-<UUID>.json` (LocalLibrary.swift:119) y `preferences-before-playlists-<UUID>.json` (LibraryPreferences.swift:58) nunca se purgan; mapa `duplicate-replacements.json` crece sin límite. Conservar los N últimos.
17. **Protección de archivos**: `library.json`/`preferences.json` se escriben con `.atomic` sin `completeFileProtection...UntilFirstUserAuthentication` (sí lo usan los de widget). Ficheros de audio importados en Application Support deberían marcarse `isExcludedFromBackup` si no se quieren en iCloud Backup.
18. **WaveformCache**: caché en disco (`Caches/Waveforms`) sin límite/evicción (WaveformView.swift:~52-60); `memory.removeAll()` al llegar a 32 (LRU simple mejor).
19. **`previous()` siempre salta atrás** (WavePlayer.swift:298-309): convención es reiniciar la pista si `elapsed > 3 s`. `shuffle` elige aleatorio sin historial ni evitar repeticiones (`move`, :305).
20. **`LikeButton`** crea `UISelectionFeedbackGenerator()` por toque (LibraryPreferences.swift:231); usar `.sensoryFeedback` (iOS 17). `Color.red`/`foregroundStyle` con `scheme` manual → usar `.primary`.
21. **Accesibilidad**: etiquetas presentes en botones (bien, `accessibilityAdjustableAction` en seek), pero: tamaños fijos (`.frame(width:44,height:44)`) sin `@ScaledMetric`/Dynamic Type en iconos y filas (PlayerViews.swift:20-25, 218-230; DiscoverView:167-169); `accessibilityHidden(true)` en el área con gesto de retroceso (PlayerViews.swift:75) debe tener acción alternativa; el estado de reproducción de la fila (`active`) no se expone a VoiceOver (`accessibilityAddTraits(.isSelected)` / valor "Reproduciendo"); `WaveArtwork` totalmente oculta sin etiqueta cuando es el único contenido. Comprobar contraste de `WaveTheme.secondary` sobre `surface`.
22. **Obsoleto/estilo**: patrón `ObservableObject`+`@Published`+`@EnvironmentObject` en todo el proyecto (preferir `@Observable` + `@Environment(Type.self)`); `DispatchQueue.main.async` en representables (DockActivity.swift:23, ScrollChrome.swift:33,61, WaveTabReselectionObserver.swift:41); `.onChange` ya usa la forma de 2 parámetros (OK). Vistas largas en una línea (cadenas de modificadores de 200+ caracteres) → extraer subvistas/ViewModifiers; `WaveApp.swift` 559 líneas mezcla app, tabs, library y servidor.

## Tests (cobertura)
Hay 62 tests (WaveAPITests 7, LocalLibraryTests 6, LibraryPreferencesTests 6, DiscoverTests 13, WidgetBrowserTests 10…). Faltan:
- **WavePlayer**: sin tests de cola/shuffle/repeat, interrupciones, route change, restauración (`restoreWidgetQueue`), `seek` generations (singleton no inyectable; ver #13).
- **WaveAPI**: usar `URLProtocol` mock para timeouts, 4xx/5xx, Content-Type incorrecto, `setLike` fallback toggle (carrera), `allContents` con fallo parcial.
- **Cloud**: descarga con hash incorrecto, fallo a mitad (huérfanos), `undoCloudDownload` con cambios locales, `publishCloud` cancelado.
- **LocalLibraryStorage**: reentrancia del actor durante import (importar + ocultar simultáneo), biblioteca grande (rendimiento con `measure`).
- **DeviceMusicLibrary**: sin tests (extraer lógica pura agrupar/ordenar).
- Sin UI tests ni auditoría de accesibilidad automática (`performAccessibilityAudit()` iOS 17).
- Test de rendimiento: `body` de listas con 10k canciones (`XCTClockMetric`/`XCTHitchMetric`).

---

# Estado actual de sync de biblioteca Wave (iOS / Mac / servidor)

## 1. Backend (Flask, puerto 5002 tras nginx)

### Auth
- NO hay auth ni cuentas en nada de biblioteca/likes/playlists/cloud. `CORS(app)` abierto (app.py:20). Cualquiera con la URL lee/escribe/borra.
- Único token: `REMOTE_TOKEN` (app.py:939-960) solo para `/api/remote/play`. "user" en playlists (`/api/playlists/<user>`) es un string libre de la URL, sin verificar (app.py:794).
- Spotify search-token con rate limit por IP (desktop_api.py:107).

### Almacenamiento (todo disco/JSON, sin SQLite)
- Audio: `downloads/<carpeta[/sub]>/<archivo>`; identidad = ruta relativa POSIX `Carpeta/archivo.ext`.
- `play_stats.json` (app.py:40-52): `{relPath: {count, first, last, liked}}`. Likes viven aquí (sin timestamp de like; sin tombstones).
- `downloads/.wave-library.json` (desktop_api.py:18,38): `{hidden:[relPath], orders:{scope:[relPath]}}` (scope `*` o carpeta). Sin versión/timestamp.
- `playlists/<user>/<id>.json` (app.py:788-914): `{name, tracks:[relPath], created, updated}`; id = slug del nombre (colisión si mismo nombre). Ni desktop ni iOS lo usan hoy (grep no encuentra consumidores).
- `sources.json` (carpeta -> URL SoundCloud), `metadata_cache.json` (ID3 por ruta+mtime).
- `.wave-cloud/`: `blobs/<sha256>`, `operations/<id>.json` (journal), `hash-cache.json`, `aliases.json` (renombrados/relocate).

### Endpoints
cloud_api.py (blueprint `/api/cloud`):
- GET `/api/cloud/manifest` (:136) -> `{revision, tracks:[{path,hash,size,url}], folders:[top-level]}`. Lista COMPLETA cada vez (sin paginación ni delta ni `since`); hash sha256 con caché por (size,mtime_ns,inode). `revision` = hash de la lista (sirve para "¿cambió algo?", no para delta). Sin mtime/fecha por pista.
- GET `/api/cloud/blob/<sha256>` (:158) send_file con Range (`conditional=True`); 409 si el contenido cambió.
- POST `/api/cloud/upload` (:176) -> `{id}`; PUT `/api/cloud/upload/<id>?path=` (:182) stream, límite 512 MB, comprueba disco, guarda `expected` = hash actual; POST `.../commit` (:217) idempotente; 409 si otro cliente cambió esa ruta desde el PUT (optimistic concurrency por ruta). Transacción atómica con journal, recuperación al arrancar.
- GET `/api/cloud/history` (:232), POST `/api/cloud/undo/<id>` (:240) ventana 30 min.
- POST `/api/cloud/relocate` `{track, folder}` (:268): mueve archivo, copia stats (likes) al destino, guarda alias origen->destino (`canonical()` lo usa `/api/like`, :79).
- Solo AÑADE/MODIFICA por la API pública; no hay endpoint de borrado de canción ni de renombrado de carpeta (solo vía undo o relocate). Subida requiere carpeta (>=2 segmentos).
app.py:
- GET `/api/folders` (:192), `/api/folder/<path>/tracks` (:222, metadatos ID3: name, artist, duration, has_art, play_count, relPath, url `/music/...`), `/music/<path>` (:271, nginx sirve audio), `/api/folder/<f>/zip` (:292), `/api/library` (:339, plano, antiguo), `/api/artwork/<path>` (:643), `/api/metadata/<path>` y `/batch` (máx 500).
- Likes: GET `/api/likes` (:748) -> `{relPath:true}` (completo, sin timestamps); POST `/api/like` `{track, liked?}` (:757) last-write-wins, resuelve alias. Servidores viejos solo toggle.
- POST `/api/play` (:719), GET `/api/stats` (:736).
- Descargas SoundCloud: `/api/playlist/download`, `/api/download`, `/api/status/<job>`, `/api/sources` (GET/POST/DELETE), `/api/playlist/sync`.
- Party / remote: `/api/party/*`, `/api/remote/*`.
desktop_api.py:
- GET/POST `/api/desktop/state` (:59): acciones `hidden` (lista paths + bool) y `order` (scope + paths). Valida que cada path exista; escritura atómica. Sin versionado: POST order reemplaza lista completa (last-write-wins).
- `/api/spotify/status`, `/api/spotify/search-token`.

### Lo que NO hay
Manifiesto de metadatos/prefs, versiones por entidad, timestamps de modificación por pista/like/playlist, tombstones de borrado, delta (`since`/cursor), paginación, cuentas/auth, ETag en manifest, log de cambios, borrado/renombrado de carpetas por API, subida de playlists/likes en batch.

## 2. Desktop (Electron)
- `server-client.cjs`: `ServerLibrary` (request con timeout 25 s / 120 s cloud; sin cabeceras de auth). id de pista servidor = base64url(relPath). Lee `/api/folders`, `/api/folder/*/tracks`, `/api/desktop/state`; `edit()` POST state; `played()`.
- `cloud-client.cjs` (`CloudClient`, raíz = `userData/cloud-library-<hash(server)>`):
  - `upload(library)`: GET manifest, compara hash local vs remoto por `cloudPath`, PUT solo diferentes, commit. cloudPath = `basename(rootLocal)/relPath` (main.cjs:26) -> la carpeta local elegida pasa a ser carpeta de primer nivel en la nube. Sin detección de borrados locales.
  - `download()`: GET manifest, baja blobs con verificación sha256 e idle-watch 60 s, backup + journal + undo 30 min, índice `.wave-cloud-index.json` (lista previa del manifiesto). Si una pista ya no está en el manifiesto y la copia local no cambió -> se borra localmente; si cambió -> error (conserva). Es el único camino de borrado propagado (servidor->Mac).
  - Disparo: botones manuales `cloud-upload` / `cloud-download` (ui/app.js:337-338). No hay sync automático.
- `library.cjs`: scan local (`scanLibrary`), id local = sha256(root+'\0'+relPath), estado `.wave-library.json` en la carpeta local (hidden/orders, mismo formato que servidor). `resolveTrack`, `inside`.
- Likes: `syncLikes()` (app.js:332) GET `/api/likes` al foco y cada 15 s; `setFavorite` (:333) POST `/api/like` con clave `track.cloudPath||relPath`; estado `sharedLikes` en memoria (servidor = fuente de verdad, sin copia local).
- relocate (app.js:354) -> `/api/cloud/relocate`; la copia local no se actualiza hasta "descargar" (el viejo se borra por el índice).
- Playlists de usuario: no existen en Mac (solo carpetas + hidden/orders).
- IPC main.cjs:180-188 (`wave:cloud-*`, `wave:like`, `wave:relocate`).
- Conflictos: upload usa 409 de commit ("Otra plataforma ha actualizado..."); descarga protege cambios locales; sin merge: se aborta.

## 3. iOS
- `WaveAPI.swift`: solo HTTPS, sin auth. Modelos `WaveFolder{name,count}`, `WaveTrack{id=relPath,...}`, `LibraryState{hidden,orders}`. `get/post`, `setHidden`, `saveOrder`, `setLike(path,liked)` (reintenta toggle en servidores viejos).
- `CloudLibrary.swift`: `CloudTrack{path,hash,size}`, `CloudManifest{revision,tracks,folders}`, `CloudOperation{id,expires,changed}`; `cloudUpload` (PUT desde fichero), `cloudRequest` (POST), `cloudDownload` (blob a temporal). UI "Nube · iOS y Mac": botones manuales Subir / Descargar / Deshacer / Historial, selector de carpeta para descargar.
- `LocalLibrary.swift`: `LocalSong{id=UUID, file=UUID.ext, folder, name, artist(=carpeta al bajar), duration, originalFilename, cloudPath, cloudServer, cloudHash, hidden}`; índice `Application Support/WaveMusic/library.json`. Copia propia de los audios (importa, no referencia). `publishCloud` (:359): sube TODO lo local (cloudPath = folder/originalFilename) cuyo hash difiera, luego sube likes locales a servidor y `synchronizeServer`. `cloudDownload` (:317): reemplaza canciones del mismo servidor en el ámbito; las que no están en manifiesto desaparecen (sin comprobar cambios locales), undo 30 min con hash del índice. Metadatos de iOS: name = nombre de fichero sin extensión (no ID3 del servidor), duration vía AVAsset.
- `LibraryPreferences.swift`: `preferences.json` {favorites:Set<String>, playlists:[FolderPlaylist{id,title,folder,source,server}], ...}. Clave favorito: `serverBase+relPath` (cloud/servidor) o `local:<uuid>` (no ligada). Playlists iOS = carpetas fijadas (no listas de pistas), locales por UUID. `synchronizeServer` (:169): servidor es fuente de verdad (reemplaza favoritos de ese servidor); solo la primera vez ("recovering") empuja los likes locales que faltan (nunca propaga un unlike offline).
- `hidden` y `orders`: iOS lee/escribe `/api/desktop/state` para canciones de servidor; para locales `hidden` en LocalSong y `reorder` local.

## 4. Diferencias de modelo
| | Servidor | Mac | iOS |
|---|---|---|---|
| Id canción | relPath `Carpeta/.../archivo.ext` (sin hash; hash solo en manifest) | local: sha256(root+relPath); nube: cloudPath `basename(root)/relPath`; servidor: base64url(relPath) | UUID local + cloudPath opcional; relPath servidor |
| Carpetas | jerárquico por ruta | jerárquico por ruta (raíz local añade nivel) | `folder` string jerárquico; "playlists" = carpetas fijadas |
| Likes | `play_stats[relPath].liked` bool | solo servidor (en vivo) | set local `server+path` o `local:uuid` + espejo del servidor |
| Playlists de pistas | `playlists/<user>/*.json` (sin uso) | no | no |
| Hidden/orden | `.wave-library.json` | idem en carpeta local | servidor o campo local |
| Metadatos | ID3 (mutagen) en servidor | mtime/size | AVAsset duración; título = nombre archivo |
| Renombrar/mover | relocate + alias | relocate vía API | relocate local + cloudPath |
La misma canción con mismo contenido en distinta ruta = dos pistas (no hay dedupe por hash entre rutas).

## 5. OpenSpec
- `iphone-library-sync`: 0 tareas hechas. Sync directo Mac<->iPhone por red local (NWListener+Bonjour, HMAC, reglas por carpeta, conflictos con sufijo "(iPhone)/(Mac)", plan/vista previa); la nube del servidor aparece solo como "alternativa" (tarea 3.6, reutilizar endpoints cloud). Choque conceptual: es P2P, no hub servidor; si el objetivo es servidor central, esta propuesta se solapa y probablemente se debe re-scopear o sustituir; sí se reutiliza su motor de plan (comparar con estado de última sync, conflictos duplicando) y la idea de caché de hashes.
- `streaming-playlist-sync`: Spotify Connect, planificador de playlists SoundCloud en el servidor (`sync_scheduler.py`, `sync_history.json`, `/api/sources/changes?since=` con sondeo 60 s), streaming SC. No toca el modelo de biblioteca; solo coincide en el patrón de sondeo `since` y en `sources.json`. Sin choque directo; cuidado: el scheduler escribe en `downloads/` (nuevos archivos) que el sync debe tratar como cambios del servidor, y debe respetar flock con múltiples workers.

## 6. Tests
- `tests/test_cloud_api.py` (5 tests unittest, Flask test client): subida Mac -> bajada iOS + undo tras reinicio, conflicto entre dispositivos 409 y undo caducado, relocate preserva like + alias, rutas inválidas/symlinks, manifest no duplica blobs.
- `tests/test_like_endpoint.py` existe (likes).
- `desktop/test/cloud-client.test.cjs`: descarga/actualización/restauración, relocate, descarga corrupta no modifica, subida omite idéntico (con fetch simulado).
- `desktop/test/cloud-integration.cjs`: Electron net.fetch -> Flask real en 127.0.0.1:5099 (manual, no entra en `npm test`).
- No hay tests de playlists endpoint, `/api/desktop/state`, ni iOS (XCTest en `ios/WaveTests`, no revisado).

## Qué falta para sync bidireccional completo
1. Identidad estable de pista (sha256 como id de contenido + ruta como ubicación; alias para moves/renames).
2. Manifiesto de metadatos (likes con timestamp, hidden, orders, playlists con `updated`/versión por entidad) y endpoint delta (`since`/cursor) + tombstones para borrados.
3. Endpoints de borrado/renombrado de pista y carpeta con journal/undo; hoy los borrados solo se propagan servidor->clientes vía diff del manifiesto.
4. Autenticación real (token por dispositivo/cuenta) y namespacing por usuario (playlists, likes).
5. Playlists de pistas reales en ambos clientes (hoy iOS = carpetas fijadas; servidor tiene endpoint sin uso) con migración de `FolderPlaylist`.
6. Motor de sync automático (arranque/foco/BG) en cliente en vez de botones; estado "última sincronización" por cliente para detectar cambios por ambos lados.
7. Unificar clave de likes iOS (`local:uuid` vs `server+path`) y cloudPath de Mac (prefijo `basename(root)`).
8. Manifest paginado/ETag (hoy se hashea y lista todo en cada GET, bloqueante con lock global).

## Riesgos
- Conflictos: likes/hidden/orders son last-write-wins sin timestamps -> un unlike offline se pierde; orders reemplaza lista entera. Playlists id = slug del nombre.
- Borrados: sin tombstones; iOS borra canciones locales ausentes del manifiesto sin comprobar cambios locales; Mac sí protege. Propagar borrados exige confirmación/undo (ya hay undo 30 min, ventana corta).
- Archivos grandes: 512 MB por subida, sin reanudación (ni resume en PUT), `timeout` 300 s; blob GET con Range sí. Manifest rehashea con un lock global (puede bloquear al servidor); iOS hace fingerprint de todo en cada publish.
- Auth: servidor abierto; añadir auth rompe clientes viejos y hay que migrar iOS (solo HTTPS) y Mac (sin cabeceras).
- Rutas: normalización Unicode (macOS NFD vs NFC en iOS/Linux), nombres duplicados, `startswith('.')` ocultos, sólo extensiones AUDIO, sin symlinks.
- Gunicorn multi-worker: locks `threading` no protegen entre procesos (cloud_api, stats JSON). streaming-playlist-sync prevé varios workers.
- `/api/library` y `zip` usan solo `Path.name` (no jerárquicos): rutas anidadas no soportadas en esos endpoints.
