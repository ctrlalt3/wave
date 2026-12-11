# Design

## Context

- El servidor Flask no tiene autenticación (salvo `REMOTE_TOKEN` en `/api/remote/play`), con `CORS(app)` abierto (`app.py:20`). Hay traversal en `/api/file/<job_id>/<filename>` (`app.py:630-636`), `_sanitize_folder_name` (`app.py:353-357`) y `/api/remote/play` (`app.py:963-980`), y SSRF por subcadena `"soundcloud.com" in url` (`app.py:608-617`, `:122`).
- La identidad de pista es la ruta relativa. El hash SHA-256 solo existe en el manifiesto de `cloud_api.py` (`:136`), que lista todo en cada GET y hashea bajo un lock global (`:112-130`, `:160-190`). Los likes viven en `play_stats.json` sin marca de tiempo; ocultas y orden en `.wave-library.json`; las playlists de pistas (`playlists/<user>/*.json`) no las usa ningún cliente.
- Mac (`cloud-client.cjs`) solo sincroniza por botones y borra localmente si el manifiesto ya no la lista. iOS (`LocalLibrary.swift`) rehashea toda la biblioteca en cada arranque (`:105-111`), reescribe `library.json` por canción (`:196-199`) y puede borrar sin comprobar cambios locales. Un unlike hecho sin conexión nunca se propaga (`LibraryPreferences.swift:169`).
- En producción corre gunicorn con varios workers: los locks `threading` no protegen entre procesos.
- Del plan P2P sustituido (`archive/2026-12-09-iphone-library-sync-superseded`) se reutilizan: el motor de plan que compara contra el estado de la última sincronización, la vista previa con espacio necesario, la confirmación explícita de borrados y la conversión AAC/ALAC con `afconvert`.

## Goals / Non-Goals

**Goals:** servidor como hub único; identidad estable de pista; sync automático y convergente Mac ↔ servidor ↔ iOS; borrados y renombrados seguros; seguridad mínima suficiente para exponer el servidor.

**Non-Goals:** P2P o red local; multiusuario (un único usuario con varios dispositivos); escribir en Música de Apple (solo lectura); sincronizar Spotify; CRDTs completos.

## Decisions

### D1. Token por dispositivo con alta por código de un solo uso
Cada dispositivo guarda un token aleatorio de 256 bits; el servidor guarda solo su hash SHA-256 en SQLite (`devices`: id, nombre, hash, creado, último uso, revocado). El primer dispositivo se da de alta con un código de 8 caracteres de un solo uso, válido 10 minutos, generado en el servidor (`python3 auth.py new-code`); los siguientes, con un código generado desde un dispositivo ya autorizado (`POST /api/auth/codes`). `POST /api/auth/enroll {code, name}` devuelve el token una sola vez. Comparación con `hmac.compare_digest`, solo cabecera `Authorization: Bearer`, nunca query string.
- *Descartado:* token compartido único (revocar uno obliga a reconfigurar todos y no identifica quién escribió); auth_basic de nginx (no se integra con Keychain/safeStorage ni con descargas en segundo plano de iOS, y no distingue dispositivos); OAuth/cuentas (sobredimensionado para un solo usuario); mTLS (alta fricción en iOS).

### D2. Autenticación global en `before_request` con periodo de gracia
Un único `before_request` exige token en todo salvo `/api/health` (y la página estática). Flag `WAVE_AUTH_ENFORCE`: `0` (gracia: acepta sin token pero registra `legacy_client` en el log y expone en `/api/health` si hay clientes legacy), `1` (obligatorio). Orden de despliegue: servidor con gracia → clientes nuevos → cuando el log no muestre legacy durante 7 días, `ENFORCE=1`. Durante la gracia las rutas de escritura destructiva nuevas (`/api/sync/*`, `/api/auth/*`) ya exigen token.
- *Descartado:* decoradores por ruta (se olvidan rutas nuevas, como pasó con cloud_api); corte inmediato (rompe iOS e instalaciones de Mac sin aviso).

### D3. Endurecimiento de rutas y red
Un helper único `safe_library_path(rel)` (rechaza `.`/`..`, segmentos que empiezan por `.`, bytes nulos, normaliza a NFC, resuelve y exige `is_relative_to(DOWNLOAD_DIR)`) sustituye los `startswith` (`app.py:278, 649, 668, 692`), `_sanitize_folder_name`, `/api/file` (job_id debe ser UUID) y `/api/remote/play`. SSRF: `/api/download` y `resolve_soundcloud_url` usan `_is_soundcloud_url` (hostname exacto, esquema https, sin seguir redirecciones a hosts no SoundCloud). `CORS` con lista de orígenes vacía por defecto (Electron e iOS no lo necesitan). `ProxyFix(x_for=1)` para IP real tras nginx. `REMOTE_TOKEN` con `compare_digest`, solo cabecera y `chmod 600`.

### D4. HTTPS y almacén de secretos en clientes
Los clientes rechazan `http:` salvo `localhost`, `127.0.0.1`, `[::1]` y rangos privados RFC 1918/`.local` (aviso visible en la UI). El token va en Keychain (iOS, `kSecAttrAccessibleAfterFirstUnlock` para que las descargas en segundo plano funcionen) y en `safeStorage` (Mac, igual que la sesión de Spotify). Las redirecciones del cliente Mac se comprueban contra el origen del servidor.
- *Descartado:* guardar el token en `UserDefaults`/`settings.json` (texto plano).

### D5. Índice SQLite (WAL) como fuente de verdad de metadatos
`library.db` en el directorio de datos (no en `downloads/`), con `PRAGMA journal_mode=WAL`, `busy_timeout`, `synchronous=NORMAL` y una conexión por petición, de modo que varios workers de gunicorn comparten la base con bloqueo a nivel de SQLite. Tablas principales: `tracks(id, sha256, size, mtime_ns, duration, deleted_at)`, `track_paths(track_id, path_nfc, is_primary)` (alias), `folders(path, deleted_at)`, `likes(track_id, liked, ver, ts)`, `track_flags(track_id, hidden, ver)`, `orders(scope, track_ids_json, ver)`, `playlists(id, name, ver, deleted_at)` + `playlist_items(playlist_id, track_id, position_key, deleted_at)`, `devices`, `changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, entity, entity_id, op, ver, ts, device_id)`, `ops_seen(op_id, result)`.
- *Descartado:* seguir con JSON + locks (`app.py:830-910` no es atómico ni sirve entre procesos); fcntl sobre cada JSON (no da transacciones multi-entidad ni log de cambios); PostgreSQL (dependencia operativa innecesaria para un usuario).

### D6. Identidad de pista = SHA-256; la ruta es una ubicación (alias)
El id de pista es el hash de contenido. Una pista tiene una ruta principal y alias NFC (renombrados, movimientos, importaciones antiguas). La misma canción en dos rutas es una sola pista con dos alias (deduplicación). Las rutas se comparan siempre en NFC (macOS devuelve NFD, iOS/Linux NFC). El hash es incremental: caché por (size, mtime_ns, inode) en la propia tabla `tracks`, un trabajo de fondo hashea archivos nuevos o modificados sin tomar ningún lock global, y `GET /api/sync/changes` nunca hashea en línea. Un archivo editado en disco (mismo path, hash distinto) genera una pista nueva y deja la anterior como alias histórico solo si el cliente lo pide.
- *Descartado:* id por ruta (no sobrevive a renombrados ni a NFD/NFC); id UUID asignado por el servidor (los clientes no podrían deducir la identidad de un archivo local sin subirlo).

### D7. Log de cambios con cursor y tombstones
Cada mutación inserta una fila en `changes` en la misma transacción; `seq` es el cursor monotónico. `GET /api/sync/changes?since=<seq>&limit=500` devuelve cambios ordenados, `next` y `has_more`; los borrados son tombstones (`op:"delete"`) que se conservan 90 días. Si el cliente trae un cursor anterior al tombstone más antiguo, el servidor responde `410 resync_required` y el cliente hace una carga completa paginada. Los cambios de archivos hechos fuera de la API (p. ej. el planificador de `streaming-playlist-sync` escribiendo en `downloads/`) los detecta el escáner incremental (mtime + tamaño, y `inotify` si está disponible) y entran al log como cualquier otro cambio, atribuidos al dispositivo `server`.
- *Descartado:* manifiesto completo con `revision` (O(n) por petición, sin borrados); WebSockets/SSE (nginx y background de iOS lo complican; el sondeo con `since` ya es el patrón de `streaming-playlist-sync`, con intervalo de 60 s y respuesta vacía casi siempre).

### D8. Push idempotente con control de concurrencia
`POST /api/sync/push {device_id, ops:[{op_id, type, entity_id, base_ver, payload}]}`. Cada `op_id` (UUID) se guarda en `ops_seen`; reenviarlo devuelve el resultado original sin reaplicar. El resultado por operación es `applied`, `merged` (con el valor final) o `conflict` (con el estado actual del servidor). Una petición con lotes grandes se aplica en una transacción por operación para que un fallo no pierda el resto. Tipos: `like.set`, `hidden.set`, `order.set`, `playlist.create/rename/delete`, `playlist.items`, `track.rename/move`, `track.delete`, `folder.rename/delete`.

### D9. Resolución de conflictos
- **Metadatos escalares** (hidden, nombre de playlist, nombre de carpeta): último escritor gana **por campo** con el reloj del servidor (`ver` = contador por entidad y `ts` del servidor, nunca el reloj del cliente).
- **Likes**: conjunto con tombstones; cada pista tiene `liked`, `ver` (contador del servidor) y `ts` del servidor. Regla única: **entre dispositivos gana la operación `like.set` que el servidor aplica en último lugar** (orden de llegada, que incrementa `ver`). `client_seq` (contador monotónico por dispositivo) solo ordena y desduplica las operaciones de un mismo dispositivo: el servidor descarta las que tengan `client_seq` ≤ al último aplicado de ese dispositivo. Así un unlike encolado sin conexión se aplica al reconectar y no lo pisa el estado antiguo de un `GET`; un dispositivo nunca reemplaza el conjunto completo. Limitación aceptada: un unlike offline antiguo que llega tarde pisa un like más reciente de otro dispositivo (se ve en el historial y se deshace con un toque).
- **Orden de listas**: claves fraccionarias por elemento (`position_key`) en vez de reemplazar la lista entera; mover un elemento no pisa los movimientos de otro dispositivo.
- **Playlists**: elementos como conjunto con altas y tombstones por elemento; dos ediciones concurrentes se fusionan (unión de altas, quitas ganan sobre altas anteriores a la quita); renombrar es LWW por campo; borrar una playlist con ediciones posteriores de otro dispositivo la restaura con esos elementos (la edición posterior gana).
- **Archivos**: un borrado nunca se aplica en silencio sobre una copia modificada. Un cliente que ve un tombstone de pista con copia local cambiada (hash distinto al último sincronizado) conserva el archivo y lo marca «modificado localmente»; el usuario decide (conservar y re-subir como pista nueva, o borrar). Si dos dispositivos suben archivos distintos a la misma ruta, ambos se conservan: el segundo recibe el sufijo «(<dispositivo>)» (misma idea que «(iPhone)/(Mac)» del plan P2P).
- *Descartado:* LWW con reloj del cliente (relojes desfasados); CRDT completo para todo (excesivo); merge manual de likes (poco valor).

### D10. Borrado y renombrado con papelera
`track.delete` y `folder.delete` mueven los archivos a `.wave-trash/<fecha>/<sha256>` (no se borran) y generan tombstone. La papelera se purga a los 30 días (configurable) o con «Vaciar papelera», acción que exige confirmación en el cliente. `track.rename`/`track.move`/`folder.rename` actualizan alias y `track_paths` en una transacción y mueven el archivo con `os.replace`; los likes y las playlists siguen la pista por id, de modo que el viejo `relocate` queda como envoltorio de `track.move`.
- *Descartado:* borrado definitivo directo (un fallo de un cliente destruiría la biblioteca); conservar solo el undo de 30 minutos actual (ventana demasiado corta).

### D11. Subida reanudable por trozos con deduplicación
`POST /api/uploads {sha256, size, path}` devuelve `{upload_id, chunk_size, received}`; si el hash ya existe en el servidor responde `{exists:true, track_id}` y solo se añade el alias (deduplicación sin transferir). `PATCH /api/uploads/<id>` con `Upload-Offset` y el trozo; el servidor valida que el offset coincida y devuelve el nuevo offset (`HEAD` consulta el estado tras un corte). `POST /api/uploads/<id>/commit` verifica el SHA-256 completo, mueve el archivo de `.wave-uploads/` a su destino con `os.replace` y registra la pista. Los temporales caducan a las 24 h. El temporal se escribe fuera de cualquier lock; solo el registro final toma una transacción corta (corrige `cloud_api.py:160-190`). Se mantiene el límite por archivo configurable (hoy 512 MB).
- *Descartado:* adoptar tus/`tusd` (dependencia extra para un protocolo que cabe en tres endpoints); mantener el PUT único (sin reanudación, el timeout de 300 s hace fallar archivos grandes en redes móviles).

### D12. Descargas
Se mantienen `GET /api/blob/<sha256>` con `Range` y el audio por `/music/` (nginx). iOS usa una `URLSession` en segundo plano para las descargas; el token va en cabecera de cada petición. La conversión AAC/ALAC con `afconvert` del plan P2P queda como opción del Mac al subir (no se convierte al descargar): el hash del original se guarda como `source_sha256` para no reconvertir.

### D13. Compatibilidad con varios workers
Todo el estado va en SQLite (WAL); no queda estado en memoria que importe. Los trabajos de fondo (escáner de hashes, purga de papelera y tombstones) arrancan solo en el worker que obtiene `fcntl.flock` sobre `background.lock`, mismo patrón que `sync_scheduler.py` de `streaming-playlist-sync`. Con una conexión por petición y `busy_timeout`, los escritores se serializan sin bloquear a los lectores.

### D14. Migración
`python3 migrate_library.py` (idempotente, con `--dry-run`) importa: `play_stats.json` (likes y contadores), `.wave-library.json` (ocultas y orden), `.wave-cloud/aliases.json` y `blobs/`, `playlists/<user>/*.json` (se asignan al único usuario) y `sources.json` queda como está. Antes de escribir hace copia a `migration-backup/<fecha>/`. Los endpoints antiguos (`/api/like`, `/api/likes`, `/api/desktop/state`, `/api/cloud/*`) se mantienen como envoltorios sobre el índice durante la gracia y se marcan como obsoletos en `/api/health`. Los likes sin marca de tiempo entran con `ts` = hora de migración.

### D15. Mac e iOS
**Mac:** `sync-engine.cjs` con cola de operaciones en disco (JSON atómico `tmp`+`rename`), ciclo `pull → aplicar → push`, disparadores: arranque, foco de ventana, tras cada cambio local (con debounce de 3 s) y temporizador de 60 s con backoff exponencial (máx. 10 min) y jitter; se pausa sin ventana visible o sin red. Reutiliza el motor de plan del P2P: compara servidor, estado de la última sincronización y estado local, y produce un plan que se muestra como vista previa antes de cualquier borrado local o remoto. **iOS:** `LocalSong` gana `contentHash`, `size` y `mtime` (se recalcula solo si cambian size/mtime); el índice pasa a SQLite (GRDB no, para no añadir dependencias: `SQLite3` del sistema) con escrituras por lote; las descargas usan `URLSessionConfiguration.background`; los likes son optimistas con cola de operaciones.
- *Descartado en iOS:* SwiftData (iOS 17 mínimo exige reescribir el modelo y complica los tests actuales); mantener `library.json` con lotes (resuelve el O(n²) pero no da consultas ni transacciones con la cola).

### D16. Política de descarga en iOS
Dos modos por carpeta: **bajo demanda** (por defecto: se ve en la biblioteca y se transmite/descarga al reproducir, con caché acotada en MB) y **offline** (se descarga y se mantiene). La vista previa muestra el espacio necesario frente al libre antes de marcar una carpeta offline. Ver pregunta abierta 1.

## Risks / Trade-offs

- [Un bug de sync borra música] → papelera de 30 días en el servidor, vista previa y confirmación obligatorias para borrados en cliente, y los clientes nunca borran una copia modificada.
- [La migración corrompe estadísticas] → `--dry-run`, copia previa y prueba con una copia de los datos reales.
- [Cortar clientes viejos con auth] → periodo de gracia con flag y telemetría de clientes legacy en `/api/health`.
- [SQLite con varios workers] → WAL, `busy_timeout`, transacciones cortas, sin trabajo largo dentro de una transacción.
- [Biblioteca grande: primera carga lenta] → paginación y cursor; el Mac y iOS muestran progreso y pueden usar la biblioteca mientras termina.
- [Relojes de clientes desfasados] → ningún orden depende del reloj del cliente.
- [Pistas que cambian en disco fuera de la API] → el escáner las convierte en cambios del dispositivo `server`.

## Migration Plan

1. Fase 0 en el servidor con `WAVE_AUTH_ENFORCE=0`; publicar clientes con alta de dispositivo.
2. Fase 1: desplegar el índice y ejecutar `migrate_library.py --dry-run`, revisar, y ejecutar de verdad; los endpoints antiguos siguen funcionando.
3. Fases 2 y 3: activar el sync automático por dispositivo (flag en ajustes).
4. Cuando el log no muestre clientes legacy durante 7 días: `WAVE_AUTH_ENFORCE=1` y retirar los endpoints antiguos.
Reversión: apagar el flag de sync en el cliente; el servidor conserva los JSON originales en `migration-backup/`.

## Open Questions

1. ¿iOS debe descargar toda la biblioteca o solo las carpetas que marques? Propuesta de este diseño: bajo demanda por defecto y offline solo en carpetas marcadas.
2. Política de papelera: ¿30 días y borrado manual con confirmación, o más tiempo / sin purga automática?
3. ¿Los borrados hechos en un dispositivo se propagan automáticamente al otro o siempre quedan pendientes de confirmación en el segundo dispositivo?
4. ¿Qué carpetas del Mac se sincronizan por defecto: todas las de la carpeta elegida o ninguna hasta marcarlas?
5. ¿Convertir a AAC al subir desde Mac (ahorra espacio en el iPhone) o mantener siempre el original?
6. ¿El código de alta debe poder generarse solo en el servidor (SSH) o también desde un dispositivo autorizado? Este diseño permite ambos.
