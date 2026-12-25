# cli-anything-wave

## Why
Los agentes no tienen una forma estable de operar Wave sin abrir la app. La API Flask de `app.py` ya expone biblioteca, playlists, fuentes, descargas, sesiones y party, pero cada agente tendría que reinventar la autenticación y las rutas.

## What
Una CLI `cli-anything-wave` (paquete `agent-harness/`, namespace `cli_anything.wave`) siguiendo la metodología CLI-Anything.

- The CLI SHALL talk to the real Flask API (`WAVE_URL`, por defecto `http://127.0.0.1:5002`) and MUST NOT write to the library or SQLite directly; la lectura directa de SQLite es solo de lectura.
- The CLI SHALL authenticate with the device token (`WAVE_TOKEN` o `~/.config/cli-anything-wave/config.json`, 0600) and MUST NOT print the token ni tocar el Llavero.
- Every command SHALL support `--json`; every write command SHALL support `--dry-run`; REPL por defecto.
- Si el servidor no responde, el error MUST incluir la orden para arrancarlo.

## Fuera de alcance
Subidas/`sync/push` (protocolo de sincronización de clientes), `/api/relay/*`, Spotify/Beatport, despliegue al servidor, cambios en `app.py`.
