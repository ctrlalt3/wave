# Design

## Lo que ya existe (no reescribir)
- Identidad por SHA-256 (`tracks`) y rutas como alias (`track_paths`). Subir contenido repetido crea un enlace duro (`library_files.finish_existing`).
- `desktop/sync-sessions.cjs`: carpetas del Mac replicadas en `sesion/<nombre>/`, borrados con confirmación, papelera de 30 días.
- iOS: pestaña Sesión con árbol, sin conexión por carpeta e importación.

## Decisiones
- El tipo de archivo se deriva de la extensión de la ruta al consultar; no hay columna nueva.
- Historial: tabla `session_state(path, sha256)` y `session_log(id, ts, device_id, action, path, sha256)`. Una función compara `track_paths` bajo `sesion/` con `session_state` y anota diferencias; así cubre subidas, borrados, movimientos y escaneo de disco desde un solo sitio. Se ejecuta al consultar.
- Copia: `.wave-store/<sha256>` es un enlace duro de cada archivo visto en la sesión. No ocupa más y sobrevive a la papelera. `session_log` guarda nombre y ruta.
- Restore: enlace duro desde `.wave-store` a la ruta anotada; si está ocupada, sufijo. Nunca sobrescribe.
- Carpetas vacías: `mkdir` en disco; el listado las lee del disco.

## Contrato HTTP (autenticación igual que `/api/uploads`)
- `GET /api/library/index?type=flac` → `{types:{flac:{count,bytes}}, tracks:[{sha256,size,type,paths}]}`
- `GET /api/session` → `{folders:["sesion/00sesion", …], files:[{path,sha256,size,type}], types:{…}}`
- `GET /api/session/history?before=<id>&limit=100` → `{events:[{id,ts,device,action:"added"|"removed",path,sha256}]}` (más reciente primero)
- `POST /api/session/folders {path}` → `{path}`
- `POST /api/session/restore {id}` → `{path}` (`id` de un evento)

## Fuera de alcance
Renombrar o mover carpetas desde las apps; varios usuarios; restaurar una foto completa de una fecha.
