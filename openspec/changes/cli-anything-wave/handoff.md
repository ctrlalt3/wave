# Handoff

## Hecho
- `agent-harness/` (paquete `cli-anything-wave`, `cli_anything.wave`): CLI Click con REPL por defecto, `--json`, `--dry-run` en escrituras.
- Grupos: server, auth, folders, library, metadata, sources, playlists, download, jobs, sessions, remote, party, events.
- Core: `core/config.py` (URL/token, 0600), `core/client.py` (Bearer, errores con `hint`), `core/db.py` (SQLite solo lectura), `utils/wave_backend.py` (orden de arranque).
- Tests: `cli_anything/wave/tests/` — 60 en `test_core.py` + 39 en `test_full_e2e.py` (incluye `TestCLISubprocess`), contra el Flask real en subproceso con datos temporales. 99/99 con `CLI_ANYTHING_FORCE_INSTALLED=1`. Resultados en `TEST.md`.
- Skill: `skills/cli-anything-wave/SKILL.md` (generado con `skill_generator.py` y corregido a mano: la plantilla trae ejemplos genéricos de «project») + copia en `cli_anything/wave/skills/SKILL.md`.
- Instalado: `uv tool install --editable /Users/tulopetas/wave/agent-harness` → `~/.local/bin/cli-anything-wave`.
- `scripts/install-guard.sh check desktop`: OK. No se tocó nada fuera de `agent-harness/`, `skills/cli-anything-wave/`, este cambio. Sin commits.

## Cómo correr tests
`cd /Users/tulopetas/wave/agent-harness && CLI_ANYTHING_FORCE_INSTALLED=1 python3 -m pytest cli_anything/wave/tests/ -v` (el Python necesita pytest, click, requests, prompt-toolkit; el servidor usa `/Users/tulopetas/wave/.venv/bin/python`).

## Pendiente
- Revisión `egm-review`.
- Decidir si se versionan `agent-harness/` (excluir `*.egg-info`, `__pycache__`) y `skills/`.
- Sin cubrir: descargas reales, Spotify/Beatport, `/api/uploads`, `/api/sync/push`, `/api/relay/*`.
- El token de enrolamiento está limitado a 10 intentos/min por IP en el servidor.
