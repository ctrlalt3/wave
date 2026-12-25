# WAVE.md — SOP del harness

## Backend
API Flask de `app.py` (127.0.0.1:5002, detrás de nginx en el servidor). Auth por dispositivo (`auth.py`): cabecera `Authorization: Bearer <token>`; los tokens se guardan hasheados en SQLite (`wave_auth.db`); se obtienen canjeando un código de un solo uso en `POST /api/auth/enroll` (10 intentos/min por IP). Exentos de token: `/api/remote/play` (usa `X-Remote-Token`), `/api/spotify/callback`, `/api/relay/*` (token propio), `/api/health`, `/api/auth/enroll`.

## Modelo de datos
- Archivos de audio en `<BASE_DIR>/downloads/<carpeta>/`.
- `library.db` (`WAVE_LIBRARY_DB`): pistas por SHA-256, rutas NFC, registro de cambios. Solo lectura desde la CLI.
- JSON: `playlists/<user>/*.json`, `sources.json`, `play_stats.json`.
- Party y remote viven en memoria del servidor.

## Mapa de comandos → endpoints
| Grupo | Endpoints |
|---|---|
| `server status` | `GET /api/health`, `GET /api/auth/devices` |
| `auth` | `POST /api/auth/enroll`, `POST /api/auth/codes`, `GET /api/auth/devices`, `DELETE /api/auth/devices/<id>` |
| `folders` | `GET /api/folders`, `GET /api/folder/<n>/tracks` |
| `library` | `GET /api/library`, `/api/library/index`, `/api/sync/changes`, `/api/stats`, `/api/likes`; `POST /api/like`, `/api/play`; `db-stats` lee SQLite |
| `metadata` | `GET /api/metadata/<ruta>`, `POST /api/metadata/batch` |
| `sources` | `GET/POST /api/sources`, `PATCH/DELETE /api/sources/<n>`, `GET /api/sources/changes`, `POST /api/playlist/sync` |
| `playlists` | `/api/playlists/<user>[/<id>[/add\|remove]]` |
| `download`, `jobs` | `POST /api/download`, `POST /api/playlist/info`, `GET /api/status/<job>` |
| `sessions` | `GET /api/session`, `/api/session/history`; `POST /api/session/folders`, `/api/session/restore` |
| `remote`, `party` | `/api/remote/*`, `/api/party/*` |
| `events` | `GET /api/events` (desactivado en el servidor) |

## Reglas
- Nunca imprimir el token; nunca tocar el Llavero ni `.env`/`remote_token.txt`.
- Escrituras solo por la API (no saltarse `library_ops.py`).
- Errores claros; si el servidor no responde, la orden de arranque va en el error.
