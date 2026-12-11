# Proposal

## Why

Depurar Wave hoy exige escribir scripts Electron de un solo uso (como `desktop/test/smoke.cjs`), lanzar el backend a mano y pedir capturas al usuario. Claude no puede inspeccionar la app en marcha, así que cada diagnóstico es lento y depende de una persona.

## What Changes

- Nuevo servidor MCP local (stdio) en `desktop/mcp/` que arranca Wave en un entorno aislado y expone herramientas para controlarla y diagnosticarla.
- Interacción con la UI: captura, resumen del DOM, clic, escritura, evaluación de JavaScript (renderer o proceso principal, incluidos menús) y espera de condiciones.
- Diagnóstico: consola del renderer, errores del proceso principal, llamadas IPC (`wave:*`) con duración y error, peticiones de red.
- Backend Flask aislado (`WAVE_BASE_DIR` temporal) con logs consultables, llamadas autenticadas a cualquier endpoint y su web accesible desde el navegador.
- Reproducción con datos propios: copia temporal de una carpeta de música del usuario y análisis armónico con el motor local.
- Modo de servicios reales (Beatport, Spotify), apagado por defecto y activable solo por el usuario.
- Registro del servidor en `.mcp.json` del proyecto y guía de uso en `CLAUDE.md`.

Fuera de alcance: control de la app instalada (`.app`) y su configuración, producción (`tulopetas.duckdns.org`) e iOS (se prueba en el iPhone físico con las herramientas actuales).

## Capabilities

### New Capabilities
- `debug-mcp`: control y diagnóstico de Wave en un entorno aislado a través de MCP.

### Modified Capabilities

## Impact

- Código nuevo en `desktop/mcp/`; `main.cjs` no cambia.
- Nueva devDependency: `@modelcontextprotocol/sdk`.
- Nuevo `.mcp.json` en la raíz; nota en `CLAUDE.md`.
- El build no cambia: `build.files` es una lista cerrada y no incluye `mcp/`.
