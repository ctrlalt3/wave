# Handoff — server-library-sync

## Fase 0 — Backend (2026-12-09)
**Hecho:** 0.1–0.5. Tests: 38 OK (12 previos + 26 nuevos).
**Archivos:** `auth.py` (nuevo), `wave_security.py` (nuevo: `safe_library_path`, `is_soundcloud_url`, `resolve_soundcloud_url`), `app.py`, `requirements.txt` (+mutagen), `tests/{appenv,test_auth,test_path_security,test_network_hardening}.py`.
**Contrato:** cabecera `Authorization: Bearer <token>` (query rechazado). `POST /api/auth/enroll` `{code,name}` -> 201 `{deviceId,token}` (token solo una vez); código inválido/usado/caducado -> 400 `{error:"invalid_code"}`; >10 intentos/min/IP -> 429. Códigos: `python3 auth.py new-code` (8 car., 10 min, un uso) o `POST /api/auth/codes` (con token) -> `{code,expiresIn}`. También `GET /api/auth/devices`, `DELETE /api/auth/devices/<id>` (revocar). `GET /api/health` -> `{ok,enforce,legacy_clients,legacy_requests}`.
**Decisiones:** `WAVE_AUTH_ENFORCE=1` activa; en gracia sin token pasa (log `legacy_client`), con token inválido -> 401; `/api/auth/*` y `/api/sync/*` siempre exigen token. DB `wave_auth.db` (`WAVE_AUTH_DB`). CORS vacío salvo `WAVE_CORS_ORIGINS`. `WAVE_BASE_DIR` para tests. `/api/remote/play`: solo cabecera `X-Remote-Token` (los atajos Siri con token en body/query dejan de funcionar).
**Pendiente:** `wave_auth.db` a .gitignore; `app-staging.py` no se usa en el repo y conserva los agujeros: no servirlo.

## Fase 0 — Mac (2026-12-09)
**Hecho:** 0.6. `serverURL` exige https salvo localhost/loopback/RFC1918/.local. Token de dispositivo en `safeStorage` (escritura atómica, ligado al servidor). `Authorization: Bearer` en `ServerLibrary.request`/`authFetch` (cloud blobs, `wave-audio` server, onda); sin token no envía cabecera (modo gracia). Redirecciones manuales, solo mismo origen. Alta: `POST api/auth/enroll {code,name}` → `{token}`; UI en Ajustes (código, estado, quitar acceso). 401 → mensaje que pide alta.
**Archivos:** library.cjs, server-client.cjs, cloud-client.cjs, device-token.cjs (nuevo), main.cjs, preload.cjs, ui/index.html, ui/app.js, ui/style.css, test/auth.test.cjs (nuevo).
**Decisiones:** token no sale hacia Spotify (solo `authFetch` del servidor). Respuesta de enroll asumida `{token}`.
**Pendiente:** aviso visible para http privado (D4); probar contra servidor real; `npm test` 30/30.

## Fase 0 — iOS (2026-12-09)
**Hecho (0.7):** URL única `WaveServer.key`, sin dominio por defecto (3 sitios). `http` solo localhost/LAN/.local + ATS `NSAllowsLocalNetworking`. Token en Keychain (AfterFirstUnlock, por host). `Authorization: Bearer` en WaveAPI, CloudLibrary, AVPlayer (`AVURLAssetHTTPHeaderFieldsKey`), carátulas, waveform y widget browser; solo hacia el host del servidor. 401 → mensaje "sin permiso". Alta en Ajustes (código → `POST /api/auth/enroll`). Sin token sigue funcionando (gracia). 9 XCTest nuevos; 71/71 OK.
**Archivos:** Shared/WaveServer.swift, Wave/WaveAuth.swift (nuevos), WaveAPI, CloudLibrary, WaveApp, WavePlayer, WaveTheme, WaveformView, WaveWidgetBrowser, project.yml, scripts/generate-project.py (+Info.plist/pbxproj regenerados), WaveTests/WaveAuthTests.swift.
**Decisiones:** asumido `enroll` → `{"token": "..."}`. Tests requieren firma ad-hoc (`CODE_SIGN_IDENTITY=-`) para Keychain.
**Pendiente:** el widget no comparte Keychain (falta access group); sin UI de 401 global; "revocar/olvidar token".

## Fase 0 — Docs (2026-12-09)
Hecho: sección «Acceso por dispositivo» en README.md (orden de despliegue, códigos, WAVE_AUTH_ENFORCE, revocar, Siri, CORS). `wave_auth.db*` en .gitignore.
Pendiente/riesgos: 0.8 sin verificar en servidor de pruebas con cliente antiguo y nuevo. Widget iOS no comparte Keychain (falta access group). Aviso visible de http en LAN (D4) falta en Mac. `app-staging.py` conserva agujeros.

## Fase 1.1–1.5 — Servidor índice y changes (2026-12-09)
Hecho: `library_db.py` (SQLite WAL, conexión por petición, `Tx` = BEGIN IMMEDIATE), hasheo en fondo con flock sobre `background.lock` (`WAVE_SYNC_INTERVAL`=60 s, settle 2 s), id SHA-256 + alias NFC, escáner de externos, `GET /api/sync/changes`. 55 tests OK (+17 en `tests/test_library_sync.py`).
Archivos: library_db.py, app.py (`register_sync`), tests/appenv.py (`WAVE_SYNC_BACKGROUND=0`), .gitignore (`library.db*`, `background.lock`).
Contrato: `?since=&limit=` (máx 1000) → `{changes:[{seq,entity:"track",id,op:"upsert"|"delete",ver,ts,device_id,data:{sha256,size,duration,path,aliases}}],next,has_more}`; 410 `{error:"resync_required"}`; `since=0` = resync completa paginada (puede repetir upserts: cliente idempotente).
Primitivas para 1.6+: `Tx`, `add_change`, `connect`. Tablas: tracks, track_paths, changes, meta.
Pendiente: `duration` null; 1.14 sin probar. Entorno: el python del sistema no tiene flask; tests con venv.

## Fase 2.1–2.3 — Mac motor de sync (2026-12-09)
Hecho: `sync-engine.cjs` (cola + cursor + client_seq en `sync-state.json` atómico; pull→apply→push; 410 → cursor 0 y `apply(changes,{resync:true})`; 401/403 → `SyncError code:'auth'`; 400/413/422 divide lote, op mala a `state.dead`), `sync-plan.cjs` (`planSync({server,base,local})`, copia local modificada nunca se borra; `destructive(plan)` para 2.5), `sync-scheduler.cjs` (60 s, debounce 3 s, backoff hasta 10 min, jitter ±20 %). npm test 50/50.
Decisiones: `request(urlRel, opts)` → en producción `lib.authFetch(lib.url(p), o)`.
Contrato que 1.6 DEBE respetar: push → `{results:[{op_id,status:"applied"|"merged"|"conflict",...}]}`.
Pendiente: cablear en main.cjs/UI y construir estado base (2.4+).

## Fase 1.6–1.9 — Servidor push y conflictos (2026-12-09)
Hecho: `POST /api/sync/push` idempotente (`ops_seen`, transacción por op; excepción → op omitida de `results` y el cliente reintenta; op inválida → `conflict` + `error`). Likes conjunto+tombstones, `client_seq` por dispositivo (≤ último → `conflict` `stale_client_seq`), LWW por campo con reloj del servidor, claves fraccionarias (`0-9a-z`, no acaban en `0`), playlists con elementos como conjunto. 75 tests OK.
Archivos: library_ops.py (nuevo), library_db.py (`changes.data` + migración, `add_change(...,data=)`), tests/test_sync_push.py, tests/test_sync_convergence.py.
Contrato: push → `{results:[{op_id,status,ver,seq,value|current,error?}]}`; dispositivo = el del token, no `device_id` del body.
Ops → filas de changes: `like.set {liked}`→entity like (upsert/delete); `hidden.set {hidden}`→hidden; `folder.label.set {name}` (entity_id = ruta)→folder; `order.set {item_id,key|after_key|before_key}`→order id `lista/item`; `playlist.create|rename {name}`, `playlist.delete`→playlist; `playlist.items {add:[{track_id,key|after_key|before_key}],remove:[tid]}`→playlist_item id `pid/tid`.
Decisiones: edición posterior a `playlist.delete` restaura la playlist; alta con `base_ver` < ver de la quita → `merged` (gana la quita).
Pendiente: purga de `ops_seen` y tombstones de tablas nuevas; `folder.rename` con papelera es 1.10.

## Fase 2.4–2.5 — Mac carpetas y vista previa de borrados (2026-12-09)
Hecho: 2.4 checkboxes de carpetas de primer nivel en Ajustes (`sync-index.json`). 2.5 «Revisar borrados» (conteo y MB por lado + lista) y «Confirmar y borrar» que rechaza si el `planId` (sha256 del plan destructivo) cambió. npm test 54/54.
Archivos: sync-folders.cjs, test/sync-folders.test.cjs (nuevos); main.cjs (`syncFor/syncPreview/syncConfirm`, IPC `wave:sync-*`), preload.cjs, ui/index.html, ui/app.js, ui/style.css, test/smoke.cjs.
Decisiones: un id entra en el plan solo si todas sus rutas están en carpetas elegidas; sin selección no se sincroniza nada. Identidad local = sha256 con caché tamaño/fecha; rutas locales relativas a `library.root` = rutas del servidor. Borrado local verifica hash y usa `shell.trashItem`; remoto encola `track.delete` (1.10).
Pendiente: 2.5 sin marcar: `npm run test:smoke` falla en el check de `column-browser` (smoke.cjs:78). Causa: lógica `folders-collapsed` en ui/player.js, que es trabajo sin commitear previo a este cambio. Descargas/subidas no se ejecutan aún (2.6); scheduler sin arrancar (2.7).

## Smoke test (2026-12-09)
`npm run test:smoke` vuelve a pasar. smoke.cjs estaba desfasado respecto a la UI: carpetas plegadas por defecto (se despliegan antes de columnas), `working` → `busy('edit')`, texto de onda local en minúscula, bandeja → `#organizer`. 2.5 verificada.

## Fase 1.10–1.12 — Servidor papelera, subidas y blob (2026-12-09)
Hecho: 96 tests OK (+21 en tests/test_sync_files.py). Archivos: library_files.py (nuevo), library_ops.py, library_db.py.
Ops: `track.delete`, `folder.delete`, `track.restore`, `folder.restore` (entity_id = sha o ruta); `track.rename {name,from?}`, `track.move {path,from?}`, `folder.rename {path}`. Errores `conflict`: path_exists, bad_path, not_found; borrar dos veces → merged. Changes: borrado → `track delete`/`folder delete`; rename/move → `track upsert`; folder.rename → `folder delete` vieja + `folder upsert {path,renamed_from}`.
Papelera `.wave-trash/AAAAMMDD/<sha>[.n]`, tabla trash, purga 30 días (`WAVE_TRASH_DAYS`).
Uploads (Bearer): `POST /api/uploads {sha256,size,path}` → 201 `{upload_id,chunk_size:4MiB,received,path}` | 200 reanuda | 200 `{exists:true,track_id,path,conflict}` dedupe. `PATCH /api/uploads/<id>` + `Upload-Offset`, body crudo → `{received}`; 409 offset_mismatch `{received}`; 413; 400 interrupted. `HEAD` → `Upload-Offset`/`Upload-Length`. `POST .../commit` → 201 `{track_id,path,conflict,requested_path?}`; 409 incomplete; 422 hash_mismatch. Temporales `.wave-uploads/` 24 h, `WAVE_MAX_UPLOAD` 512 MB.
Blob: `GET /api/blob/<sha>` 200/206, ETag, 404, 409 blob_changed. Conflicto de ruta: `x/s (Dispositivo).mp3`, luego ` 2`.
Pendiente: `trash.empty`; likes de ids borrados no se limpian.

## Fase 2.7 — Mac estado de sync (2026-12-09)
Hecho: estado en Ajustes (+ «Sincronizar ahora») y línea en barra lateral: al día, sincronizando, N pendientes, error, sin conexión, «Última vez: hace X». Scheduler arrancado tras `createWindow()` (arranque, foco, tras borrados, 60 s; pausa oculta/sin red). npm test 57/57, smoke OK. Capturas claro/oscuro en scratchpad.
Archivos: sync-status.cjs, test/sync-status.test.cjs (nuevos); main.cjs, preload.cjs, sync-engine.cjs, sync-folders.cjs, ui/index.html, ui/app.js, ui/style.css.
Decisiones: push `conflict`+`invalid_op` → `state.dead`; otros conflict se cuentan y llegan por pull. `SyncIndex.apply` guarda entidades no-track en `data.entities[entity][id]`. Red: `net.isOnline()` cada 5 s.
Pendiente: nada consume `entities` (likes siguen por /api/likes); scheduler queda enganchado a la ventana original si `activate` la recrea; la línea lateral se parte con texto de error.

## Fase 2.6 — Mac transferencias (2026-12-09)
Hecho: subida reanudable/deduplicada y descargas del plan (`sync-transfer.cjs`, `syncTransfers` en `syncRun`, sin confirmación; borrados siguen con vista previa). Descarga a `.wavepart` oculto con Range + sha256 antes de renombrar. `afconvert` opcional solo WAV/AIFF y `config.syncConvert` = alac|aac (apagado por defecto); `index.data.sources` mapea hash original → subido. También: `attachSyncWindow()` en `activate`; línea lateral con ellipsis + title. npm test 63/63, smoke OK.
Archivos: sync-transfer.cjs, test/sync-transfer.test.cjs (nuevos); main.cjs, sync-folders.cjs, ui/style.css, ui/app.js.
Pendiente: sin UI para `syncConvert`; no se envía `source_sha256`; un fallo de transferencia hace fallar el ciclo entero (backoff); sin probar contra servidor real.

## Fase 1.13–1.14 — Migración, compatibilidad y carga (2026-12-09)
Hecho: `migrate_library.py [--base DIR] [--dry-run]` (likes y contadores de play_stats.json → `fields` scope plays; ocultas/orden de .wave-library.json; aliases.json; playlists/<user>/*.json). Copia previa en `migration-backup/<fecha>/` solo si hay algo pendiente; idempotente por op_id `mig:*`. `library_compat.py`: /api/like, /api/likes, /api/desktop/state espejan al índice y leen JSON + índice superpuesto. `_stats_lock` con flock. cloud commit → rescan; manifest reutiliza hash indexado. `/api/health` devuelve `deprecated`. 107 tests OK.
1.14: `scripts/load_gunicorn.py` (manual): 4 workers, 4932 peticiones en 30 s, 0 errores, 0 locks, 0 cursores repetidos; p95 ≤ 11 ms. Carga moderada (~160 req/s) por agotamiento de puertos efímeros en macOS.
Pendiente (1.13 sin marcar): `/api/playlists` sin envoltorio; `/api/cloud/*` upload/undo/relocate/history siguen con journal en archivos y lock por proceso (no seguro con 4 workers). Likes de pistas sin hashear solo viven en el JSON hasta indexarse.

## Fase 3.1–3.2 — iOS índice local (2026-12-09)
Hecho: `LocalSong` + `contentHash`/`size`/`mtime` opcionales (library.json antiguo decodifica; se sellan en el primer arranque). Hash solo si cambia size/mtime; arranque sin leer archivos. Import por lotes (`importBatchSize = 250`) + guardado final. 73/73 XCTest (iPhone 17 Pro, `CODE_SIGN_IDENTITY=-`); una primera pasada colgada del simulador, la segunda OK.
Archivos: ios/Wave/LocalLibrary.swift, ios/WaveTests/LocalLibraryTests.swift (proyecto regenerado).
Decisiones: lotes sobre library.json, no SQLite (D15 prevé SQLite). Contadores `fingerprintCount`/`saveCount` en el actor `LocalLibraryStorage` para tests.
Pendiente: `publishCloud` sigue fingerprinteando todo; `setHidden`/`reorder`/`cloudDownload` guardan el manifiesto completo.

## Fase 3.3–3.4 — iOS cola y cliente de sync (2026-12-09)
Hecho: `ios/Wave/SyncEngine.swift` (actor `SyncEngine` + `SyncClient(api:)`), 9 tests en `SyncEngineTests.swift`; 82/82 XCTest.
Decisiones: JSON atómico (tmp+rename), no SQLite: `sync-queue.json` (deviceId, cursor, client_seq, queue, dead) y `sync-likes.json` (likes confirmados, se guardan antes que el cursor). `setLike` encola `like.set`; `isLiked`/`likedIds` = vista optimista. `sync` = pull→aplicar→push; `onChanges` entrega otras entidades. Sin resultado → reenvío con mismo op_id; conflict ≠ stale_client_seq → dead; 400/413/422 parte lote; 410 → cursor 0. Subida: POST/PATCH Upload-Offset/HEAD/commit, reanuda desde `received`, 409 offset_mismatch (máx 5), `exists:true` evita transferir.
Pendiente: LibraryPreferences/LikeButton siguen con `/api/like` e ids por ruta (migrar a `SyncEngine.setLike` con sha256); falta scheduler (arranque, foco, red); ops ≠ like solo con `enqueue` genérico; subida sin progreso ni sesión en segundo plano; `conflict` del commit sin decodificar.

## Fase 1.13 cierre — playlists y cloud entre workers (2026-12-09)
Hecho: `/api/playlists/*` espejan escrituras al índice (ops `playlist.*`, device `legacy`) y las lecturas superponen el índice (nombre/orden del índice, quitas de clientes sync desaparecen, borrada en índice → 404); escrituras bajo `_stats_lock`, JSON atómico. `cloud_api.py`: `SharedRLock` (RLock + flock en `.wave-cloud/.lock`); recuperación de journals espera el lock; manifest/blob recargan `hash-cache.json`. 113 tests OK; carga 4 workers: 6364 peticiones, 0 errores/locks, p95 5–42 ms (más lento: cloud.manifest).
Archivos: library_compat.py (`pl_mirror_*`, `pl_overlay`, `pl_index_ids`), app.py, cloud_api.py, tests/test_playlists_compat.py, tests/test_shared_lock.py.
Riesgos: playlist id = stem del JSON (dos usuarios con mismo id se funden en el índice); cambios vía sync no reescriben el JSON hasta la siguiente escritura legacy; journals cloud siguen en archivos.

## Fase 4.2 — Carga con 20 000 pistas (2026-12-09)
Hecho: `scripts/load_20k.py` (manual; gunicorn 2 workers, `WAVE_SYNC_INTERVAL=1`; sale con 1 si hay errores/5xx/locks/tracebacks/sonda > 5 s). Indexado+hasheo 20 000 pistas ≈ 3 s, RSS pico ~141–144 MB; sondas durante el hasheo p95 ≤ 10 ms; primera sync since=0 (20 páginas de 1000) 0,32 s; incremental visible en 0,3–1,5 s. 0 errores/locks. Sin arreglos necesarios. Reverificado por el orquestador (exit 0).
Limitación: archivos de ~1,5 KB; con audio real el hasheo será de E/S (repetir en el servidor Ubuntu en 4.3).

## Fase 3.5–3.7 — iOS descargas, offline, tombstones + cableado (2026-12-09)
Hecho: `SyncDownloads.swift` (`BlobDownloader` background + `/api/blob/<sha>`, `.part` verificado tamaño+sha256, backoff, `resumeData`, limpieza de huérfanos vía `jobs.json`; `StoragePlanner` reserva 200 MB; `CachePlanner`/`OnDemandCache` LRU sin tocar lo fijado; `FolderPolicyStore`, bajo demanda por defecto), `SyncCoordinator.swift` (arranque, foreground, NWPathMonitor, tras like, 60 s, backoff máx 600 s ±20 %; 401 no cuenta), `LocalLibraryStorage.applyTombstones` (+ `LocalSong.syncedHash`; copia modificada se conserva). Likes: `PlaybackSong.sha256`, `LibraryPreferences.attach(sync)`; sin sha → `/api/like`. 98/98 XCTest sobre base 0.12 (reverificado por el orquestador).
Pendiente: UI de modo offline/espacio; `syncedHash` no se estampa al transferir; widgets usan espejo local de likes; prueba manual de 3.5 con app suspendida.

## Cambio de base iOS 0.12 → 0.16.6 (2026-12-09)
`ios/` del repo era 0.12.0 (commit inicial); la última es 0.16.6 (fuente externa, sin compilar: «candidato de fuentes»). Se instaló 0.16.6 en `ios/` y se reaplicaron 0.7 y 3.1–3.7 con `git merge-file` (base = HEAD ios 0.12). Fusión limpia en Info.plist, project.yml, WavePlayer, WaveTheme, WaveWidgetBrowser, LocalLibraryTests, generate-project.py; 18 conflictos en 8 archivos (WaveApp 7, LocalLibrary 3, CloudLibrary 2, LibraryPreferences, WaveAPI, PlaylistLibraryView, SpotifyView, WidgetLibraryIntegration). Solape: `WaveServerSettings.swift` (0.16.6) vs `WaveServer.swift` (0.7). Copia previa: scratchpad `ios-backup-0.12-ours/`.
Resultado fusión 0.16.6 (2026-12-09): 0 marcadores; `validate-xcode.py` OK; 106/106 XCTest (reverificado por el orquestador, ** TEST SUCCEEDED **).
- `WaveServerSettings.swift` eliminado: `WaveServer` es la única fuente (`key`, `address(defaults:)` vacío sin URL, `allowsInsecure`, Keychain); sin dominio por defecto. Ajustes: secciones colapsables de 0.16.6 + alta por código; campo «URL HTTPS del servidor».
- `SyncCoordinator` solo sincroniza con `WaveConnectivity.connected` (0.16.6 arranca desconectado); `sync.foreground()` al activar, cambiar servidor o conectar.
- Likes: con sha → `SyncEngine.setLike`; sin sha → cola `pendingRemoteLikes` de 0.16.6.
- LocalLibrary: estructura 0.16.6 (`importCandidate` concurrente, `managedFolderURL`) + índice; `stampHashes()` en `load()`; se quitó `hash-cache.json` (cubierto por contentHash/size/mtime).
- Tests de 0.16.6 desfasados actualizados: orden de `WaveSection` en DiscoverTests; like fallido ahora queda en local y en cola.
Pendiente: probar contra servidor real con «Conectado»; widget sin Keychain compartido; `syncedHash` no se estampa al transferir.

## Fase 4.4 — Documentación (2026-12-09)
Hecho: README.md (Acceso por dispositivo ampliada; Sincronización; Migración; Variables de entorno; Despliegue con varios workers; Revertir), desktop/README.md e ios/README.md («Acceso y sincronización con el servidor»). Puerto del README corregido a 5002 (app.py).
4.4 sin marcar: falta activar `WAVE_AUTH_ENFORCE=1` en producción (manual) y verificar pasos contra la app real.
Discrepancias encontradas: (1) no existe «flag de sync» en clientes: reversión = Mac sin carpetas marcadas / iOS «Conectado» apagado. (2) GAP: el Mac no consume `entities` (likes siguen por /api/likes) e iOS solo usa SyncEngine para likes con sha; playlists/orden/ocultas siguen por endpoints antiguos (compat los espeja al índice). Afecta a 4.1. (3) Restaurar `migration-backup` revierte solo parcialmente si ya hubo escrituras por sync. (4) Cabecera de ios/README dice 0.16.3.

## Fase 3.8 — iOS estado de sync y borrados (2026-12-09)
Hecho: sección «Sincronización» en Ajustes (`Wave/SyncStatusView.swift`, `SyncSettingsSection`): estado, última vez, descartados, descargas; «Sincronizar ahora»; «Borrados pendientes» (conteo, MB, lista, confirmación); «Carpetas sin conexión» (modo por carpeta, espacio necesario vs libre, bloquea si no cabe). Tombstones ya no se aplican solos: `sync-pending-deletes.json` + `DeletionPlan` + `applyTombstones(only:)` (se ejecuta exactamente lo mostrado; copia modificada nunca se borra). `SyncChange.Data.size`; `sync-sizes.json`. Tests: SyncStatusTests.swift. 108/108 XCTest firmados + `validate-xcode.py` exit 0 (reverificado). WaveAuthTests: `requireKeychain()` hace XCTSkip si el build va sin firmar (validate-xcode usa CODE_SIGNING_ALLOWED=NO).
Pendiente: lo descargado en modo offline va a Music/<ruta> pero NO entra en library.json (no aparece en «Mi iPhone»); `syncedHash` sin estampar; sin probar contra servidor real.

## Despliegue real (2026-12-09)
Servidor ya desplegado y migrado en `ssh ubuntu`:`~/services/wave` (unidad `sounddrop.service`, URL https://tulopetas.duckdns.org/wave/), código igual al local, 0 dispositivos de alta, `enforce:false`.
Mac: faltaban `device-token.cjs` y `sync-*.cjs` en `build.files` de desktop/package.json; corregido, npm test 63/63, reinstalada (anterior en desktop/dist/backup-instalada/).
iPhone 15 Pro: instalada con `app.wave.music.ios` sobre la 0.12.0, 537 canciones intactas (copia en ~/Wave-iPhone-backup-2026-12-09). project.yml: restaurado el App Group (xcodegen vaciaba los entitlements). La versión sale como 1.0 (1).
Pendiente: alta de ambos dispositivos y 4.3; nginx sirve `/wave/music/` y `:5000/music/` sin token (arreglar antes de `WAVE_AUTH_ENFORCE=1`); disco del servidor al 90 %.

## Audios tras auth (2026-12-09)
nginx ya no sirve `/music/` desde disco (`sounddrop` y `main-443`); pasa por Flask. Copia: servidor `~/nginx-backup-wave-20261209-191955`. Verificado: Range 206 sin token (gracia), 401 con token falso. iOS: `WaveTheme.swift` manda token al leer carátula del audio; reinstalada. Pendiente: `enforce` sigue apagado; `wave-staging` (:5001) sigue sirviendo `downloads/` sin auth; la web (`static/`) no manda token.

## Auth obligatoria activada (2026-12-09)
Dados de alta iPhone y Mac. `/etc/systemd/system/sounddrop.service.d/auth.conf` con `WAVE_AUTH_ENFORCE=1`. Verificado: music/likes/library/artwork 401 sin token (HTTPS y :5000), health 200, `/api/likes` y `/api/sync/changes` 200 con dispositivos. Revertir: borrar auth.conf, daemon-reload, restart sounddrop. Pendiente: probar web, atajo de Siri y widgets; 4.3 manual.

## Tareas 0.8 y 4.1 — Despliegue y convergencia e2e (2026-12-10)
Hecho: `tests/test_e2e_sync.py` levanta Flask real en proceso aparte con datos temporales. Rollout: gracia (cliente sin token pasa, cuenta como legacy) → alta con `auth.py new-code` → `WAVE_AUTH_ENFORCE=1` (antiguo 401, nuevo 200) → reversión. Convergencia: likes offline cruzados, playlist concurrente, renombrado, borrado con copia modificada; Mac, iPhone y servidor coinciden. README: `[Service]` en systemd, log `legacy_client`, `WAVE_AUTH_DB`, nginx `/music/`. 167 tests OK.
Límite: Mac e iPhone son simuladores en Python del protocolo; no ejercitan el código Swift ni Electron (los clientes reales aún no consumen playlists ni, en Mac, likes por sync). Eso queda para 4.3.
Pendiente: `auth.py new-code` ignora `WAVE_BASE_DIR`.

## 4.4 Revisión de docs (2026-12-10)
- Corregido: iOS no borra solo (pide confirmar en «Borrados pendientes»); `OnDemandCache` no está conectada, se quitó la caché del README; nombres de Ajustes.
- 4.4 sin marcar: pasos no probados en la app real; la activación de `WAVE_AUTH_ENFORCE` consta arriba (2026-12-09), no se comprobó en el servidor.

## 0.9 y 0.10: aviso http en Mac y token del widget (2026-12-11)
**Mac (0.9, D4):** `ui/server-security.js` `showServerSecurity(url)` muestra `#server-insecure` en Ajustes (debajo de la dirección) si la URL es `http:`. Como main solo acepta http en este Mac o en la red local (`library.cjs serverURL`), basta con mirar el esquema. La línea de estado pasa a «API del servidor conectada, sin cifrar (http)». Se llama al arrancar, al guardar y al conectar. Test: `test/server-security.test.cjs`. `npm test` 188/188. Comprobado en wave-debug (fixture en http://127.0.0.1): aviso y línea visibles.
**iOS (0.10):** `keychain-access-groups: ["$(AppIdentifierPrefix)app.wave.music.shared"]` en Wave y WaveWidgets (project.yml → xcodegen). Al ser el primer grupo, las altas nuevas se guardan ahí y el widget (`WaveKeychain.token`, que busca en todos sus grupos) las lee. `WaveKeychain.migratedToken(host:)` (Shared/WaveServer.swift), llamado desde `WaveAPI.init` (WaveAPI.swift:78), copia el token antiguo al grupo compartido y borra el original solo si la copia salió bien. Una vez por host y proceso. WaveAgent no tiene el grupo: la copia falla y el token se queda donde estaba.
Sin verificar: la migración en un iPhone real (llavero y firma reales). Los tests de llavero no se ejecutaron en el Mac para no tocar el llavero de la persona. Al instalar: abrir Wave una vez y comprobar que el widget del navegador muestra la biblioteca con auth activa.
