# Tasks

## 0. Seguridad (bloqueante)

- [x] 0.1 Crear `auth.py` con tabla `devices`, códigos de un solo uso (10 min) y `POST /api/auth/enroll`; verificar con tests en `tests/test_auth.py` de código válido, reutilizado y caducado
- [x] 0.2 Añadir `before_request` global con `WAVE_AUTH_ENFORCE`, `compare_digest` y excepción para `/api/health`; verificar con tests de 401 sin token, token revocado, token en query rechazado y modo gracia con contador legacy
- [x] 0.3 Crear `safe_library_path` y aplicarlo a `/api/file`, `_sanitize_folder_name`, `/api/remote/play`, `/music`, artwork, metadata y zip; verificar con `tests/test_path_security.py` (`..`, `%2e%2e`, `.env`, `remote_token.txt`, symlink, hermano `downloads-evil/`, nombres NFD)
- [x] 0.4 Validar URLs de SoundCloud con hostname exacto y sin redirecciones externas; verificar con tests de SSRF (`169.254.169.254`, subcadena, esquema `http`)
- [x] 0.5 Restringir CORS, añadir `ProxyFix` y endurecer `REMOTE_TOKEN` (solo cabecera, `chmod 600`); verificar con tests de cabeceras CORS y de límite de tasa por IP real
- [x] 0.6 Mac: HTTPS obligatorio salvo localhost/LAN, token en `safeStorage`, cabecera `Authorization` en `server-client.cjs`/`cloud-client.cjs`, pantalla de alta con código; verificar con `npm test` (casos `http` público, privado, loopback y almacenamiento cifrado)
- [x] 0.7 iOS: HTTPS salvo localhost/LAN, token en Keychain, `Authorization` en `WaveAPI` y `CloudLibrary`, pantalla de alta, URL de servidor única sin dominio por defecto; verificar con XCTest (`URLProtocol` mock con 401, Keychain)
- [x] 0.9 Mac: aviso visible cuando el servidor va por `http` en la red local (D4), en Ajustes y en la línea de estado; verificar con `test/server-security.test.cjs` y wave-debug
- [x] 0.10 iOS: el widget lee el token: `keychain-access-groups` compartido en Wave y WaveWidgets (project.yml) y migración del token ya guardado desde `WaveAPI.init`; verificar que compila (la migración en un iPhone real la comprueba la persona al instalar)
- [x] 0.8 Documentar el orden de despliegue y la activación de `WAVE_AUTH_ENFORCE=1` en el README del servidor y verificar la secuencia en un servidor de pruebas con un cliente antiguo y uno nuevo

## 1. Servidor: índice, sync y transferencia

- [x] 1.1 Crear `library_db.py` con esquema SQLite (WAL, `busy_timeout`, conexión por petición) y tabla `changes`; verificar con tests de 4 procesos escribiendo a la vez sin cursores duplicados
- [x] 1.2 Implementar el hasheo incremental en segundo plano con `flock` y caché (size, mtime_ns, inode); verificar con un test de que `GET /api/sync/changes` responde mientras se hashea un archivo grande
- [x] 1.3 Identidad por SHA-256, alias NFC y deduplicación entre rutas; verificar con tests de mismo contenido en dos carpetas y rutas NFD/NFC
- [x] 1.4 Escáner de cambios externos (archivos añadidos por el planificador de `streaming-playlist-sync` o a mano) hacia el log; verificar con un test que crea un archivo en `downloads/` y lo ve en `changes`
- [x] 1.5 `GET /api/sync/changes` paginado con `has_more`, tombstones y `410` por cursor caducado; verificar con tests de paginación, borrado y resincronización
- [x] 1.6 `POST /api/sync/push` idempotente (`ops_seen`) con resultados `applied`/`merged`/`conflict`; verificar con tests de reenvío de lote y fallo parcial
- [x] 1.7 Likes como conjunto con tombstones y operaciones ordenadas por dispositivo; verificar en `tests/test_sync_convergence.py` que un unlike offline no se pierde y que dos dispositivos convergen
- [x] 1.8 LWW por campo con reloj del servidor para ocultas, nombres y carpetas, y orden con claves fraccionarias; verificar con tests de ediciones cruzadas y de reloj de cliente desfasado
- [x] 1.9 Playlists de pistas con elementos como conjunto y tombstones por elemento; verificar con tests de altas concurrentes, quita contra alta y borrado contra edición posterior
- [x] 1.10 `track.delete`, `folder.delete`, `track.rename`, `track.move` y `folder.rename` con papelera `.wave-trash/` y purga a 30 días; verificar con tests de restauración, likes tras renombrar y que ningún borrado elimina el archivo
- [x] 1.11 Subida reanudable (`POST /api/uploads`, `PATCH`, `HEAD`, `commit`) con deduplicación y temporales fuera de lock; verificar con tests de corte y reanudación, offset erróneo, hash incorrecto y subida lenta sin bloquear otras rutas
- [x] 1.12 Conflicto de archivo en la misma ruta (sufijo con el dispositivo) y `GET /api/blob/<sha256>` con Range y `409`; verificar con tests de dos subidas distintas a una ruta
- [x] 1.13 `migrate_library.py` con `--dry-run`, copia previa e idempotencia, y envoltorios compatibles de `/api/like`, `/api/likes`, `/api/desktop/state` y `/api/cloud/*`; verificar con tests sobre una copia de datos de ejemplo y con los tests existentes de `tests/test_cloud_api.py` y `tests/test_like_endpoint.py`
- [x] 1.14 Prueba con gunicorn de 4 workers y carga mixta (likes, push, subida, changes); verificar que no hay errores `database is locked` ni cursores repetidos

## 2. Mac

- [x] 2.1 Crear `sync-engine.cjs` con cola de operaciones en disco (escritura atómica) y ciclo pull, aplicar y push; verificar en `npm test` con un servidor simulado (reenvío, reinicio con cola pendiente)
- [x] 2.2 Motor de plan (estado de la última sincronización frente a servidor y local, reutilizado del diseño P2P) con protección de copias modificadas; verificar con tests de plan para añadir, borrar, renombrar y modificado localmente
- [x] 2.3 Disparadores automáticos (arranque, foco, cambios con debounce y temporizador) con backoff exponencial y jitter; verificar con tests con reloj simulado
- [x] 2.4 Selección de carpetas sincronizadas en ajustes; verificar que no se descarga, sube ni borra nada fuera de ellas
- [x] 2.5 Vista previa de borrados con conteo y espacio, y confirmación; verificar con un test de que se ejecuta exactamente el plan mostrado y con la prueba de humo (`npm run test:smoke`)
- [x] 2.6 Subida reanudable y deduplicada desde el Mac (con conversión AAC/ALAC opcional con `afconvert`); verificar con una subida interrumpida y reanudada y con un FLAC que no se reconvierte
- [x] 2.7 Estado de sync en la UI (al día, sincronizando, pendientes, error, sin conexión, última vez); verificar con capturas en claro y oscuro y con la prueba de humo

## 3. iOS

- [x] 3.1 Persistir `contentHash`, `size` y `mtime` en `LocalSong` con migración de `library.json`; verificar con XCTest de que no se lee ningún archivo al arrancar con una biblioteca sin cambios
- [x] 3.2 Índice local por lotes o SQLite y fin del guardado por canción; verificar con un XCTest de importación de 2000 canciones con número de escrituras acotado
- [x] 3.3 Cola de operaciones local durable y likes optimistas; verificar con XCTest de like sin conexión, reinicio y envío posterior
- [x] 3.4 Cliente de `changes`/`push` y subida reanudable; verificar con XCTest usando `URLProtocol` mock (cursor, 410, reenvío, offset)
- [x] 3.5 Descargas con `URLSessionConfiguration.background`, reintentos y sin archivos huérfanos; verificar con XCTest de fallo a mitad y comprobación manual al suspender la app
- [x] 3.6 Carpetas bajo demanda u offline con espacio necesario frente a libre y caché acotada; verificar con XCTest del cálculo de espacio y de la expulsión de caché
- [x] 3.7 No borrar canciones con cambios locales al aplicar tombstones; verificar con XCTest de copia modificada frente a copia intacta
- [x] 3.8 Pantalla de estado de sync y vista previa de borrados; verificar con capturas en el simulador y `scripts/validate-xcode.py` tras regenerar con XcodeGen

## 4. Verificación integrada y documentación

- [x] 4.1 Test de convergencia de extremo a extremo (simuladores de Mac e iOS contra Flask real): likes offline cruzados, playlists concurrentes, renombrado, borrado con copia modificada; verificar que los tres estados coinciden tras sincronizar
- [x] 4.2 Prueba de carga con una biblioteca de 20 000 pistas: primera sincronización, `changes` incremental y consumo del servidor; verificar tiempos y memoria aceptables y sin bloqueos
- [ ] 4.3 Prueba manual con Mac e iPhone reales y el servidor Ubuntu (alta, sincronizar, borrar con confirmación, modo avión, subir un archivo grande cortando la red); verificar hashes y papelera
- [ ] 4.4 Documentar alta de dispositivos, migración, política de papelera y reversión en `README.md`, `desktop/README.md` e `ios/README.md`; verificar que los pasos coinciden con la app y activar `WAVE_AUTH_ENFORCE=1` cuando el log no muestre clientes legacy
