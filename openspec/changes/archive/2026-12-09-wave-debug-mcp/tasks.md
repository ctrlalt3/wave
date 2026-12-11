# Tasks

## 1. Base: arrancar y ver

- [x] 1.1 Añadir `@modelcontextprotocol/sdk` como devDependency y confirmar su API con `find-docs`
- [x] 1.2 Extraer el servidor falso y la música de prueba de `smoke.cjs` a `desktop/mcp/fixture.cjs`
- [x] 1.3 Crear `desktop/mcp/harness.cjs`: userData temporal, stubs de diálogo/shell/portapapeles, `require('../main.cjs')`, órdenes por IPC
- [x] 1.4 Crear `desktop/mcp/server.cjs` con `wave_start`, `wave_stop`, `wave_screenshot`
- [x] 1.5 Registrar el servidor en `.mcp.json` y verificar un arranque real

## 2. Interacción

- [x] 2.1 `wave_snapshot` (elementos visibles con id, texto y estado; salida acotada)
- [x] 2.2 `wave_click`, `wave_type`, `wave_eval`, `wave_wait` con errores claros
- [x] 2.3 `wave_eval` con `target: "main"`; verificar activando un menú

## 3. Diagnóstico

- [x] 3.1 Capturar consola, excepciones del proceso principal, IPC y red en el búfer
- [x] 3.2 `wave_logs` con filtros, límite y redacción de secretos

## 4. Backend real

- [x] 4.1 `desktop/mcp/backend.py` y opción `backend: "flask"` con `WAVE_BASE_DIR` temporal
- [x] 4.2 Enrolado automático del dispositivo y logs de Flask en `wave_logs`
- [x] 4.3 `wave_api` y URL local de la web; verificar en el navegador integrado

## 5. Datos propios y servicios reales

- [x] 5.1 `wave_start` con `musicDir` (copia temporal con límite) y `engineDir`; verificar que el original no cambia
- [x] 5.2 Modo real con `WAVE_MCP_REAL_SERVICES=1` y `WAVE_MCP_BEATPORT_DIR`; aviso en `wave_start`

## 6. Cierre

- [x] 6.1 Test `desktop/test/mcp.test.cjs` (redacción, búfer, error sin sesión, copia de `musicDir`, modo real apagado por defecto)
- [x] 6.2 Prueba de extremo a extremo: arrancar, abrir carpeta, reproducir, provocar un error y verlo en logs
- [x] 6.3 Documentar uso en `CLAUDE.md`; `npm test` y `npm run test:smoke` en verde
