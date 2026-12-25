# cli-anything-wave

CLI para agentes que opera **Wave** (música: biblioteca, playlists, fuentes, descargas, sesión, party) a través de su API Flask real. No reimplementa nada: todas las escrituras van por la API; solo `library db-stats` lee `library.db` (SQLite en modo solo lectura).

## Requisitos
- Wave en marcha: `cd /Users/tulopetas/wave && .venv/bin/python app.py` (escucha en `127.0.0.1:5002`).
- Python >= 3.10.

## Instalación
```bash
uv tool install --editable /Users/tulopetas/wave/agent-harness
which cli-anything-wave
```

## Configuración
| Qué | Cómo |
|---|---|
| URL | `--url`, `WAVE_URL` o `url` en la config (por defecto `http://127.0.0.1:5002`) |
| Token | `WAVE_TOKEN` o `~/.config/cli-anything-wave/config.json` (0600). Nunca se imprime |
| Token remoto (`remote play`) | `WAVE_REMOTE_TOKEN` en el entorno (no se lee `remote_token.txt`) |
| Dueño de playlists | `--user` o `WAVE_USER` (por defecto `default`) |

Enrolar el dispositivo (código de 8 caracteres, 10 min, un uso; se obtiene con `python3 auth.py new-code` en el repo de Wave o con `auth new-code` desde otro dispositivo ya enrolado):
```bash
cli-anything-wave auth enroll --code ABCD2345 --name mi-agente
cli-anything-wave auth status
```

## Uso
```bash
cli-anything-wave                       # REPL
cli-anything-wave --json server status
cli-anything-wave folders list
cli-anything-wave playlists create "Viernes" --track "Alfa/uno.mp3"
cli-anything-wave playlists delete viernes --dry-run
```
`--json` va antes del grupo. Cada escritura acepta `--dry-run` (imprime la petición, no la envía). Los errores salen con código 1; con `--json`, como `{"error", "message", "status", "hint"}`. Si Wave no responde, el `hint` trae la orden para arrancarlo.

Grupos: `server`, `auth`, `folders`, `library`, `metadata`, `sources`, `playlists`, `download`, `jobs`, `sessions`, `remote`, `party`, `events`.

## Fuera de alcance
Subidas y `/api/sync/push` (protocolo de sincronización de los clientes), `/api/relay/*`, Spotify/Beatport, `/api/events` (el servidor lo devuelve desactivado).

## Tests
```bash
cd /Users/tulopetas/wave/agent-harness
CLI_ANYTHING_FORCE_INSTALLED=1 python3 -m pytest cli_anything/wave/tests/ -v -s
```
Arrancan el Flask real del repo (con `.venv/bin/python`) en un puerto libre y con datos temporales; no tocan la biblioteca ni los tokens del usuario. Necesitan `pytest`, `click`, `requests` y `prompt-toolkit` en el Python que corre pytest. Plan y resultados en `tests/TEST.md`.
