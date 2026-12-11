
## iOS (3.1–3.4)

- `Downloads.swift`: `DownloadLink.normalize` valida host y ruta de Beatport/Spotify (prefijo `/es/` o `/intl-es/`, barra final opcional) y envía el texto pegado, no la URL canónica. `DownloadLink.timeout`: 12 min SoundCloud, 65 el resto. `DownloadStatus` añade `total`, `doneCount`, `unmatched` (`title`, `reason` opcional) y `partial`.
- `DownloadsView.swift`: «n de total» (solo si total > 1), aviso «Puede que la lista esté incompleta.» y desplegable «Faltan n canciones» al terminar, también en error. `reason` se muestra tal cual: el servidor debe enviarlo en español.
- `DownloadsTests.swift` ampliado. `build-for-testing` en `generic/platform=iOS` sin firma: compila.
- 3.4 sin marcar: los tests no se han ejecutado en el iPhone. No hizo falta `xcodegen` (no hay archivos nuevos).

## Servidor (tareas 1, 2 y 4) — hecho

Archivos: `link_downloads.py`, `beatport_match.py`, `spotify_beatport.py`, `tests/test_link_downloads.py`, `tests/test_spotify_beatport.py`; enganche en `app.py` (`start_download`, parámetro `runner`); `README.md`; `.gitignore` (`.wave-beatport.lock`).

Tests: `.venv/bin/python -m unittest discover tests` → 199 OK (el `python3` del sistema no tiene Flask).

### Contrato

`POST /api/download` con `Authorization: Bearer <token de dispositivo>`, cuerpo `{"url": "...", "folder": "sesion/Viernes"}` (`folder` opcional, por defecto `Descargas`).
- 200 `{"job_id": "<uuid>", "folder": "<ruta>"}`
- 401 `{"error": "unauthorized"}` · 400 `{"error": "Carpeta de destino no válida"}` · 400 `{"error": "URL de SoundCloud requerida"}` (enlace no admitido)

`GET /api/status/<job_id>`:
```json
{"status": "queued|downloading|done|error", "error": null, "folder": "Descargas",
 "files": ["a.m4a"], "paths": ["Descargas/a.m4a"], "new_count": 1, "skipped": 0,
 "total": 3, "done_count": 3, "partial": false,
 "unmatched": [{"title": "Artista – Canción", "reason": "No está en Beatport."}]}
```
- En `queued` solo hay `status, error, folder, files, paths`; el resto es opcional.
- `done_count` = canciones procesadas (nuevas, repetidas o no descargadas), no solo descargadas.
- Spotify publica `total`, `done_count`, `unmatched`, `partial` canción a canción. Beatport los publica solo al terminar; ahí el `title` de un fallo es genérico («Canción no descargada») y `reason` va en español (región / código HTTP; otros errores: «beatportdl falló: …» con la línea recortada).
- `error` puede traer canciones ya guardadas (`paths`) si la sesión falla a mitad.

### Pendiente
Instalar `beatportdl` en el servidor, desplegar (los 3 módulos nuevos + `app.py`) y probar con descargas reales. La detección de errores en la salida de beatportdl solo está probada con un binario simulado.

## Revisión

- Arreglado: `unmatched[].reason` y `error` de Beatport llegaban como la línea en inglés de beatportdl (`_reason` en `link_downloads.py`).
- Sin hallazgos en subprocess, validación de host, rutas, auth, credenciales, locks ni contrato JSON/Swift. SoundCloud sin cambios de flujo.

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
