# Handoff

## Fase 1: limpieza de navegación (iOS), 2026-12-09

Hecho:
- 1.1: borrado `ios/Wave/SpotifyView.swift` (nada suyo se usaba fuera; tenía cambios sin commitear, copia en el scratchpad de la sesión), caso `.spotify` y mención en el texto de Ajustes > Conexión. `project.yml` e Info.plist no tenían nada de Spotify. Proyecto regenerado con `xcodegen` (el diff del pbxproj solo quita ese archivo).
- 1.2: `WaveSection` queda en `local, server, playlists` (el gesto y las pestañas salen de `allCases`). Engranaje en la barra de navegación (izquierda) de la raíz de cada sección, en `WaveHome.content`. Ajustes es una hoja con `NavigationStack` y botón «Listo»; se cierra al abrir un enlace de widget o la vista En reposo. `WaveSidebar` recibe `openSettings`. Ajustado el test de gestos en `DiscoverTests.swift`. WaveDock* no necesitó cambios.

Verificado en el iPhone 15 Pro:
- Tests: 108 ejecutados, 107 pasan. Falla `WaveAuthTests.testServerHasNoHardcodedDefault` porque lee `Wave/WaveApp.swift` del disco del Mac, inaccesible desde el dispositivo; su aserción (sin «duckdns») comprobada con grep.
- Build, instalación y lanzamiento correctos.

Pendiente:
- 1.3: comprobación visual (tres secciones; engranaje abre Ajustes y «Listo» vuelve a la misma sección). Barra lateral (horizontal) sin comprobar.
- `ios/README.md` sigue mencionando Spotify (documentación, no se tocó).

## Fase 2: nuevo aspecto (iOS), 2026-12-09

Hecho: `PRODUCT.md` y `DESIGN.md` (sin entrevista, supuestos marcados). Dirección «hierro y señal»: hormigón/hierro, naranja de señal (nuevo color «Wave», por defecto; el selector sigue) y SF condensada. Tokens en `WaveTheme.swift`. Placas con iniciales en carpetas, títulos de pantalla visibles, canción activa destacada, play cuadrado, ajustes para texto grande. Contraste calculado ≥4.92:1. `build-for-testing` correcto; tests sin ejecutar (no hay iPhone).

Pendiente: 2.1 aprobación del usuario. 2.3 en el iPhone 15 Pro: claro/oscuro y cada color; títulos grandes con buscador y engranaje (también en horizontal); texto grande (listas, reproductor, barra inferior, cambio de tamaño con la app abierta); carpetas con nombres raros; vista En reposo; ejecutar tests.

## Fase 3.1–3.2: sesión en Mac y contrato para iOS
Hecho: `desktop/sync-sessions.cjs`, Ajustes > Carpetas de sesión, op `track.path.delete` (`library_ops.py`). Tests: `sync-sessions.test.cjs`, `tests/test_session_folders.py`.

**Contrato iOS** (no hay endpoint nuevo):
- Carpeta de sesión = `sesion/<nombre>/` (rutas NFC). `<nombre>` = carpeta del Mac; puede haber varias.
- Árbol: de `GET /api/sync/changes`, entidad `track`, usar **todas** las `data.aliases` (no solo `data.path`) que empiecen por `sesion/`. Un mismo sha puede estar en varias subcarpetas. `upsert` reemplaza sus aliases; `delete` las quita todas.
- Importar: `/api/uploads` con `path: "sesion/<nombre>/<sub>/<archivo>"` dentro de una sesión existente (el Mac ignora las demás). Usar el `path` devuelto: puede llevar sufijo.
- Borrar: tras confirmar, push `{type:"track.path.delete", entity_id:<sha>, payload:{path}}`; nunca `track.delete` (borra todas las copias). Restaurar: `track.restore`.

Pendiente: desplegar `library_ops.py` (sin él los borrados de sesión no se aplican); probar con el disco real.

## Fase 4.1: descargas a carpeta (servidor), 2026-12-09
Hecho en `app.py`; tests `tests/test_download_folder.py` (124 OK con `.venv`). Sin desplegar.

**Contrato iOS** (auth como el resto):
- `POST /api/download` `{"url":"https://soundcloud.com/…","folder":"sesion/<nombre>/hard"}`. Sirve para canción y playlist. `folder`: relativa a la biblioteca, anidada, se crea si falta.
- 200 `{"job_id","folder"}` (`folder` normalizada NFC).
- 400 `{"error":"URL de SoundCloud requerida"}` o `{"error":"Carpeta de destino no válida"}`.
- `GET /api/status/<job_id>` (sondear): `{"status":"queued|downloading|done|error","folder","paths":[rutas],"files":[nombres],"error":null|texto,"new_count","skipped"}`; los dos últimos solo en `done`. 404 = trabajo desconocido. Sin porcentaje.
- `skipped` = ya estaba ese nombre. Reintentar = nuevo POST. Máximo 10 min; si falla no se guarda nada.
- Al llegar a `done` ya está en `/api/sync/changes`.

Sin `folder`, todo igual que antes. `/api/playlist/download` también acepta `folder`.

## Fase 3.3–3.5: Sesión en iOS, 2026-12-09

Hecho: pestaña «Sesión» (`SessionView`, `SessionDeletionsView`, `SessionTrashView`), índice por `aliases` (`SessionIndex`), borrar/restaurar/importar/subir (`SyncSessions`), papelera local de 30 días (`SessionTrash`). Sin conexión por subcarpeta, bajo demanda por defecto. La primera sincronización relee el índice entero. Corregido en `SyncEngine`: en un resync, cada página vaciaba lo anterior. Tests en `SessionTests.swift`.

Verificado: `xcodegen` + `build-for-testing` genérico. Tests compilados, **no ejecutados**.

Pendiente en el iPhone 15 Pro: ejecutar tests; árbol igual que en el Mac; reproducir en streaming y sin conexión; importar y ver que llega al Mac; borrar en ambos sentidos y restaurar (requiere `library_ops.py` desplegado).

## Fase 4.2: Descargas en iOS, 2026-12-09

Hecho: quinta pestaña «Descargas» (`Downloads.swift`: validación, API y cola; `DownloadsView.swift`). Destinos: «Descargas», carpetas del servidor y carpetas de sesión con subcarpetas. Sondeo cada 2 s; un corte de red no da la descarga por fallida. La cola vive en memoria: se pierde al cerrar la app. `ios/README.md` actualizado (sin Spotify; Sesión y Descargas).

Verificado: `xcodegen` + `build-for-testing` genérico. La validación de URL pasa ejecutada en el Mac con `swift`; `DownloadsTests.swift` compilado, **no ejecutado**.

Pendiente en el iPhone 15 Pro: ejecutar tests; cinco pestañas y barra lateral; pegar canción y playlist, descargar a `sesion/…`, ver progreso, error y reintento; modo desconectado. Requiere desplegar el `app.py` de 4.1.

## Fase 5: revisión final, 2026-12-09

Arreglado (con test, compilado sin ejecutar):
- iOS: una canción restaurada (o la relectura completa que fuerza la Sesión) seguía en «Borrados pendientes» y permitía borrar para siempre la copia local.
- iOS: una descarga atrasada podía pisar un archivo importado o restaurado en esa ruta.
- iOS: contra un servidor sin actualizar, Descargas daba «terminado» sin guardar en la carpeta; ahora avisa.
- Textos: plurales («1 canción», «1 ya estaba») y aviso de borrado (el Mac pide confirmación).

Verificado: `npm test` 85, Python 124, `build-for-testing` genérico.

Riesgos sin tocar:
- Desplegar `library_ops.py`/`app.py` antes de borrar: un servidor viejo descarta `track.path.delete` y no se reintenta (la canción se queda en el servidor).
- `run_scdl_playlist` (anterior) puede borrar un archivo subido a esa carpeta durante la descarga si su nombre coincide con uno existente.

## Despliegue del servidor, 2026-12-09
`app.py` y `library_ops.py` desplegados en `ssh ubuntu:~/services/wave` (`sounddrop.service`). Copia previa: `~/wave-backup-20261209-210017` (código, library.db, wave_auth.db). Health 200, 2070 canciones antes y después, scdl 3.0.3. Disco: 9,7 GB libres frente a 8,6 GB de 00sesion.
Pendiente: reinstalar la app del Mac, probar en iPhone y una descarga real.

## Reinstalación Mac, 2026-12-09
App reinstalada en /Applications/Wave.app (arm64, firma verificada). Anterior en desktop/dist/backup-instalada/Wave-20261209-220251.app. Sin abrir todavía.

## Servidor: incidente y limpieza, 2026-12-09
Minero (`/tmp/cpu`, c3pool) en el cgroup de claude-dashboard: proceso matado, servicio parado (sigue enabled), archivos y evidencia en `~/cuarentena-20261209`. Vía de entrada sin investigar; credenciales sin rotar. Limpieza aprobada: de 9,7 a 27 GB libres; Wave OK (2070 canciones). certbot y logrotate en estado failed.

## Intrusión: causa, 2026-12-09
Vía: nginx :4033 -> claude-dashboard :4035, `/ws/terminal` sin autenticación. Sesiones el 3, 4 y 6 de diciembre (IPs 104.28.213.128, 104.28.245.127, 149.113.111.235; Firefox/Windows). Instalaron xmrig a mano (bash_history 1187-1212). Listaron /home/ubuntu vía /api/files. Sin claves SSH, usuarios ni cron nuevos.
Cerrado: regla ufw 4033 borrada, servicio disabled, línea de keepalive-all.sh comentada (copia en ~/cuarentena-20261209).
Pendiente: rotar credenciales; puertos 5432, 6379, 3000, 5678, 9090 (docker) abiertos a internet.

## 3.6: carátulas y «Añadir a Sesión», 2026-12-09
Carátulas: las filas solo miraban la copia local; ahora piden `/api/artwork/<ruta>` (sin cambios de servidor). `AddToSession.swift`: hoja de destino con «Nueva carpeta», desde el menú contextual de canciones y carpetas/playlists (iPhone y servidor; las del servidor se descargan y se vuelven a subir). La app Música queda fuera. «Nueva carpeta» pasa arriba en Sesión.
iPhone 15 Pro: 148 tests, fallan `testServerHasNoHardcodedDefault` (conocido) y `testSeekPublishesLatestPosition…` (reproductor, no tocado). Instalada y lanzada. Pendiente: comprobación visual.

## 3.3–3.6: tests en el iPhone 15 Pro, 2026-12-10
Sin cambios de código; solo `xcodegen` y `xcodebuild test` en el dispositivo: 146 tests, falla únicamente `testServerHasNoHardcodedDefault` (conocido: lee fuentes del Mac). Pasan todos los de Sesión (árbol, importación, borrado, restauración, papelera) y `testSeekPublishesLatestPosition…`. 3.3 y 3.5 marcadas.

Pendiente a mano en el iPhone: árbol igual que en el Mac; sin conexión por subcarpeta; importar y ver que llega al Mac (3.4); borrar en ambos sentidos y restaurar; carátulas, «Añadir a Sesión» y «Nueva carpeta» (3.6).

## 4.2: tests en el iPhone 15 Pro, 2026-12-10
Sin cambios de código (`xcodegen` + `xcodebuild test`): 146 tests, los 6 de `DownloadsTests` pasan; falla solo `testServerHasNoHardcodedDefault` (conocido).
Pendiente a mano en el iPhone: ver la pestaña Descargas; pegar canción y playlist; descargar a `sesion/…`; progreso, error y reintento; modo desconectado.

## 2.1: PRODUCT.md y DESIGN.md actualizados, 2026-12-10
Solo documentos (`/PRODUCT.md`, `/DESIGN.md`), sin entrevista; supuestos marcados. Se mantiene «Hierro y señal». PRODUCT recoge las cinco secciones; DESIGN pasa al formato estándar de `impeccable` (tokens en cabecera) e incluye Sesión y Descargas. Sin sidecar `.impeccable/design.json` (es para vista web).

Para 2.3, el código aún no cumple: play circular (`PlayerViews.swift`), colores por carpeta, letra fija y radio 20 en `LocalStorageView.swift`, avisos en naranja de sistema en `WaveDock*`, radios 12/20 sueltos.

2.1 sin marcar: falta la aprobación del usuario.

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
