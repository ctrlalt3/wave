# Design

## Context

`desktop/test/smoke.cjs` ya demuestra la técnica: fija `userData` temporal, sustituye `dialog` y `net.fetch`, hace `require('../main.cjs')` y maneja la ventana con `executeJavaScript` y `capturePage`. El backend acepta `WAVE_BASE_DIR`.

## Goals / Non-Goals

**Goals:** ciclo arrancar → interactuar → leer logs → reiniciar sin intervención humana; respuestas cortas.
**Non-Goals:** depurar la app empaquetada, el servidor de producción o iOS; sustituir los tests.

## Decisions

```
Claude ──stdio MCP──▶ mcp/server.cjs ──IPC de Node──▶ mcp/harness.cjs (Electron)
                           │                              └─ require('../main.cjs')
                           └─ spawn ─▶ python3 mcp/backend.py (Flask, opcional)
```

1. **Harness en el proceso principal con IPC de Node**, en vez de `--remote-debugging-port` o Playwright. No abre puertos, no añade dependencias pesadas y alcanza proceso principal y renderer. `main.cjs` no cambia.
2. **Envolver `ipcMain.handle` y `net.fetch` antes del `require`** para trazar IPC y red.
3. **Logs en un búfer circular en memoria** (p. ej. 2000 entradas), con redacción de tokens.
4. **Pocas herramientas** (cada una cuesta contexto): `wave_start`, `wave_stop` (reiniciar = parar y arrancar), `wave_snapshot`, `wave_screenshot`, `wave_click`, `wave_type`, `wave_eval` (`target: "renderer"` por defecto, cubre `window.wave.*`; `"main"` para el proceso principal), `wave_wait`, `wave_logs`, `wave_api`.
5. **Servidor falso por defecto**, extraído de `smoke.cjs` a `mcp/fixture.cjs`; Flask real opcional. `backend.py` importa `app` y lo sirve en un puerto libre, sin tocar `app.py` (que fija el 5002).
6. **`eval` en main con los módulos de Electron en el ámbito.** Basta para menús, atajos y ventanas. Las variables internas de `main.cjs` no son accesibles; exponerlas obligaría a modificarlo.
7. **`wave_api` desde el servidor MCP**, con el token del dispositivo enrolado, que nunca se devuelve. La web se prueba abriendo la URL local en el navegador integrado.
8. **`musicDir` se copia** al temporal (límite 2 GB); `engineDir` se escribe en el `settings.json` temporal y no se copia.
9. **Servicios reales por variable de entorno**, no por parámetro: así lo decide el usuario y no el modelo. Beatport lee las credenciales de `WAVE_MCP_BEATPORT_DIR`; Spotify exige que el usuario inicie sesión en la sesión temporal.

## Risks / Trade-offs

- `wave_eval` ejecuta código arbitrario, y en main puede saltarse los stubs → es una barrera contra accidentes, no un sandbox; solo por stdio local.
- En modo real se pueden crear playlists o controlar la reproducción → apagado por defecto y Claude confirma antes de escribir en una cuenta.
- La autenticación del backend puede exigir enrolar el dispositivo → generar un código con `AuthStore.new_code` en la base temporal y llamar a `wave.enroll`.
- Sin modo real, Beatport y Spotify no están disponibles → sus llamadas quedan en los logs.
- Divergencia entre fixture y Flask → usar `backend: "flask"` para bugs de servidor.
