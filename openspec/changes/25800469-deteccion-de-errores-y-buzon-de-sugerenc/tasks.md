# Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] Menu.buildFromTemplate
- [ ] setSource(
- [ ] app.whenReady().then
- [ ] dialog.showErrorBox('Wave'
- [ ] "files": [
- [ ] window.wave.onSource
- [ ] DOMContentLoaded
- [ ] WaveSidebar(section:
- [ ] struct WaveSettingsView
- [ ] keyboardShortcut
- [ ] sources: [Wave, Shared]
- [ ] require('../main.cjs')

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] Alcance A. Apps «Wave Desktop»/«Wave iOS», project «wave» (confirmar en Fuentes). Desktop: astral.cjs con fs, fetch y dir inyectables, un archivo por informe (pila ≤16 KB, log ≤20 líneas, 200 informes, 7 días). setTimeout solo con cola, espera creciente hasta 30 min; 400/413 se descartan; 401/404/429/red se reintentan. Token con safeStorage, nunca va al renderer; sin cifrado no se envía. require dentro de try/catch con no-op; se añade a build.files. main.cjs: uncaughtException (escritura síncrona y showErrorBox), unhandledRejection, render-process-gone y .catch de whenReady. Sin marcador de sesión ni catch con notice. Menú «Enviar sugerencia…» con atajo: toma `source` y abre el panel. Mejoras por IPC; ack después de mostrarlas. Renderer: error/unhandledrejection con deduplicado. iOS: AstralReporter no ObservableObject, Task.detached, llavero, envío solo en el simulador. Buzón en sheet desde la barra lateral o atajo. Error de prueba solo en DEBUG. Ejecutar xcodegen. No pude marcar tasks.md: plan mode, solo lectura.
- [x] Archivos: ios/Wave/AdaptiveLayout.swift, desktop/astral.cjs, desktop/main.cjs, desktop/preload.cjs, desktop/ui/app.js, desktop/ui/index.html, desktop/package.json, desktop/test/astral.test.cjs, desktop/test/smoke.cjs, ios/Wave/AstralReporter.swift, ios/Wave/WaveApp.swift, ios/WaveTests/AstralReporterTests.swift, ios/Wave.xcodeproj/project.pbxproj, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/tasks.md, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/handoff.md

## 5. Revisión
- [x] Revisar los cambios

## 6. Cierre de la revisión y iPhone real (ticket 87035854)
- [x] iOS: `setToken` reenvía la cola (cuenta los archivos antes de programar el envío)
- [x] iOS: errores reales enganchados: NSSetUncaughtExceptionHandler + marcador que sube como crash en el siguiente arranque, y `record` en los catch de reproducción y de carpetas del servidor
- [x] Relay Flask `relay_api.py` (RELAY_TOKEN, 256 KB, 200 ítems/8 MB, TTL 7 días), registrado en app.py, `.env.example` y tests/test_relay_api.py
- [x] Desktop: `relay-poller.cjs` (ASTRAL_TOKEN + RELAY_TOKEN + WAVE_RELAY_URL; al arrancar y cada 5 min, backoff a 30 min, stop en before-quit), en build.files, con test
- [x] iOS: en dispositivo envía al relay con WAVE_RELAY_TOKEN (Debug.xcconfig + Local.xcconfig sin versionar; vacío en Release); xcodegen regenerado
- [x] Comprobado: grep sin tokens en el repo, Info.plist de Release vacío, e2e local Flask -> poller -> receptor
- [ ] Pendiente de la persona: crear RELAY_TOKEN en el servidor, Local.xcconfig en el Mac, WaveTests en simulador (no hay runtime instalado), desplegar
