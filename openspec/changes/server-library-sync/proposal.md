# Proposal

## Why

Mac e iPhone sincronizan hoy la biblioteca con botones manuales («Subir», «Descargar») sobre una nube de archivos que solo añade y modifica. No hay identidad de pista estable, ni borrados, ni sincronización de playlists, y un «no me gusta» hecho sin conexión se pierde. Además el servidor no tiene autenticación: cualquiera que conozca la URL puede escribir, borrar y descargar, y hay fallos de rutas (path traversal) y SSRF. El usuario decide que el servidor Ubuntu sea el **hub** de sincronización entre Mac e iOS y descarta la sincronización P2P (cambio `iphone-library-sync`, ya archivado como sustituido).

## What Changes

- **Fase 0, seguridad (bloqueante)**: token por dispositivo con alta mediante código de un solo uso, `before_request` en todas las rutas salvo salud, CORS restringido, `ProxyFix`, arreglo de path traversal y SSRF, HTTPS obligatorio en clientes (salvo localhost/LAN), token en Keychain (iOS) y `safeStorage` (Mac), con periodo de gracia para no romper los clientes actuales.
- **Fase 1, servidor**: índice SQLite (WAL) con pistas identificadas por SHA-256 y alias de ruta en NFC; metadatos (likes, playlists de pistas, ocultas, orden, carpetas) con versión por entidad; log de cambios con cursor monotónico y tombstones; `GET /api/sync/changes` paginado y `POST /api/sync/push` idempotente; borrado y renombrado con papelera; subida reanudable por trozos con deduplicación por hash; hash incremental; migración de los JSON actuales; compatible con varios workers.
- **Fase 2, Mac**: cola local de operaciones, sync automático en segundo plano con backoff, carpetas sincronizadas, vista previa antes de borrados y estado de sync en la UI.
- **Fase 3, iOS**: hash persistido en `LocalSong`, índice local sin reescrituras completas, cola local, descargas en segundo plano, descarga bajo demanda u offline por carpeta, no borrar sin comprobar cambios locales y likes optimistas.
- **Fase 4**: pruebas de convergencia entre los tres extremos y documentación.

## Capabilities

### New Capabilities
- `api-security`: autenticación por dispositivo, alta con código, rutas seguras, CORS, SSRF y transporte seguro.
- `library-index`: índice SQLite del servidor, identidad por hash, metadatos versionados, migración y papelera.
- `sync-protocol`: log de cambios con cursor, push idempotente y reglas de resolución de conflictos.
- `track-transfer`: subida reanudable por trozos, deduplicación por hash, hash incremental y descargas con Range.
- `mac-library-sync`: motor de sync del Mac (cola, segundo plano, carpetas, vista previa, estado).
- `ios-library-sync`: motor de sync de iOS (hash persistido, índice, cola, descargas en segundo plano, offline por carpeta, likes optimistas).

### Modified Capabilities
<!-- Ninguna: el proyecto aún no tiene specs principales. -->

## Impact

- **Servidor**: `app.py`, `cloud_api.py`, `desktop_api.py`; nuevos `auth.py`, `library_db.py`, `sync_api.py`, `uploads.py`; migración desde `play_stats.json`, `.wave-library.json`, `.wave-cloud/` y `playlists/`. Despliegue con gunicorn y varios workers.
- **Mac** (`desktop/`): `server-client.cjs`, `cloud-client.cjs`, `main.cjs`, `preload.cjs`, nuevo `sync-engine.cjs`, UI de estado y vista previa.
- **iOS** (`ios/`): `WaveAPI.swift`, `CloudLibrary.swift`, `LocalLibrary.swift`, `LibraryPreferences.swift`, Keychain, `project.yml`.
- **Clientes actuales**: siguen funcionando durante el periodo de gracia con el flag `WAVE_AUTH_ENFORCE=0`.
- **Convivencia con `streaming-playlist-sync`**: sus descargas del planificador escriben en `downloads/`; el índice las detecta como cambios del servidor (ver design).
- **Fuera de alcance**: P2P/red local, multiusuario, escritura en Música de Apple (se mantiene la lectura actual).
