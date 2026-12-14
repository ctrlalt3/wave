# Wave

App de música en tres frentes: **desktop** (Electron), **backend** (Flask, Python) e **iOS** (SwiftUI). Idioma de trabajo: español.

## Estructura
- `desktop/` — app Electron. Procesos en `*.cjs` (`main`, `preload`, `library`, `harmonic`, `beatport-client`, `spotify-connect`, `playlist-convert`), UI en `desktop/ui/`.
- `app.py`, `cloud_api.py`, `desktop_api.py` — backend Flask (puerto 5002, detrás de nginx).
- `ios/` — app SwiftUI. El proyecto se genera desde `ios/project.yml` (XcodeGen); no edites `Wave.xcodeproj` a mano.
- `openspec/` — specs y cambios (`openspec/changes/`). `specs/` — docs de diseño y research.
- `graphify-out/` — mapa del código (se regenera solo; consúltalo antes de explorar a ciegas).

## Comandos
```bash
# Desktop (desde desktop/)
npm test                 # node --test test/*.test.cjs
npm run test:smoke       # electron test/smoke.cjs
npm start                # lanza la app
npm run dist:zip         # build + firma + verificación (macOS)

# Backend (desde la raíz)
python3 -m unittest discover tests -v
python3 app.py
```
- Los `desktop/test/*-real.cjs` son scripts manuales contra servicios o librerías reales, no forman parte de `npm test`.
- `desktop/test/test_desktop_api.py` no corre con `npm test`; ejecútalo aparte.

## Depurar desktop (MCP `wave-debug`)
Registrado en `.mcp.json`. Abre Wave aislada: datos temporales, música de prueba, sin red externa.
- `wave_start` → `wave_snapshot` / `wave_screenshot` → `wave_click`, `wave_type`, `wave_eval`, `wave_wait` → `wave_logs` → `wave_stop`.
- Reiniciar tras cambiar código: `wave_stop` y `wave_start`.
- Música propia: `musicDir` (trabaja sobre una copia).
- `backend: "flask"` y `wave_api` usan el Flask instalado en `.venv`.
- Cuentas reales solo si el usuario define `WAVE_MCP_REAL_SERVICES=1`.
- iPhone real: `iproxy 7771 7771` y luego `ios_state` / `ios_act` (no requieren `wave_start`).
- Simulador iOS: `.astral/simulator-seed` (Astral lo ejecuta tras instalar; usa `ASTRAL_APP_DATA`) deja 3 canciones en la carpeta «Pruebas» desde `.astral/seed/`; idempotente, solo reemplaza esa carpeta.

## Reglas
- Cambios no triviales pasan por `openspec` (artefactos en español; encabezados y SHALL/MUST en inglés).
- No leas ni edites `.env` ni `remote_token.txt`. `downloads/` y los audios no se versionan.
- Antes de dar algo por terminado en `desktop/`: `npm test`.
- Nunca se pierde una funcionalidad entre versiones instaladas: antes de instalar iOS o desktop, `scripts/install-guard.sh check ios|desktop`; después, `mark`.
- Desktop: un módulo nuevo que cargue `main.cjs` va también en `build.files` de `package.json`, o la app instalada falla al abrir (lo vigila `test/package-files.test.cjs`).
- Servidor (`ssh ubuntu`, `~/services/wave`, `sounddrop.service`): nada se arregla solo en el servidor. Todo cambio va primero a git. Antes de desplegar, compara con lo que hay allí (`md5sum *.py`), sube solo lo que toca y guarda una copia `.bak-<fecha>`.
- El buzón del iPhone (relay `/api/relay/*`) va con su propio token y queda fuera de `register_auth`; lo recoge Astral cada 5 min. Wave desktop no tiene que estar abierto.

La orquestación por fases (`/orquestar`, modelos de agentes, ahorro de tokens) es global: ver `~/.claude/CLAUDE.md`.
