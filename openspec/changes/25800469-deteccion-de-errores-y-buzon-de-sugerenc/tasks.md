# Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] process.on('uncaughtException'
- [ ] safeStorage.encryptString
- [ ] app.isPackaged
- [ ] NSSetUncaughtExceptionHandler
- [ ] targetEnvironment(simulator)
- [ ] kSecClassGenericPassword
- [ ] catch { notice(
- [ ] settings-notice
- [ ] WaveSettingsView
- [ ] will-quit
- [ ] node --test desktop/test

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [ ] Alcance A: solo desktop y simulador iOS. No se tocan app.py, cloud_api.py ni el servidor. App «Wave Desktop»/«Wave iOS»; project «wave» (confirmar en Fuentes). Desktop: nuevo astral.cjs con cola en userData (200 informes, 7 días). Token con safeStorage, que nunca vuelve al renderer. Activo si !app.isPackaged o con interruptor. Usa net.fetch con timeout de 5 s tras crear la ventana, reintenta cada 60 s y con 401 se pausa. main.cjs: uncaughtException (escritura síncrona y luego el diálogo de siempre), unhandledRejection, render-process-gone y un marcador de sesión para cierres. Canales trusted() report-error/suggest con la sección de `source`. Avisa una vez y hace ack. iOS: AstralReporter.swift con cola en disco, token en el llavero y NSSetUncaughtExceptionHandler más marcador. Solo envía con `targetEnvironment(simulator)`. En el iPhone guarda y no envía. Buzón en Ajustes, con la sección previa. Tests: smoke con un Astral falso, test de la cola y WaveTests. Sin permiso de escritura, no marqué tasks.md.
- [ ] Archivos: desktop/astral.cjs, desktop/main.cjs, desktop/preload.cjs, desktop/ui/app.js, desktop/ui/index.html, desktop/test/astral.test.cjs, desktop/test/smoke.cjs, ios/Wave/AstralReporter.swift, ios/Wave/WaveApp.swift, ios/WaveTests/AstralReporterTests.swift, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/tasks.md, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/handoff.md

## 5. Revisión
- [ ] Revisar los cambios
