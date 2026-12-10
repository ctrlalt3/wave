# Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] ingest-contract.md AstralReporter
- [ ] /v1/report
- [ ] /v1/updates/ack
- [ ] WaveSection
- [ ] WaveSettingsView
- [ ] contextBridge.exposeInMainWorld
- [ ] handle('wave:
- [ ] app.whenReady
- [ ] register_cloud_api
- [ ] project.yml sources Wave
- [ ] test/smoke.cjs

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] Resumen: no hay nada de telemetría en el código. No existen manejadores de errores, Keychain ni Logger.  iOS: nuevo AstralReporter con cola en disco y envío en segundo plano. Se arranca desde WaveApp (ios/Wave/WaveApp.swift). Los cierres se detectan con un marcador de sesión que se revisa en el siguiente arranque. La pantalla actual sale de WaveSection. El token va en el llavero e interruptor y buzón van en WaveSettingsView. Al arrancar se consulta /v1/updates, se avisa una vez y se confirma con ack. En el iPhone real 127.0.0.1 no llega al Mac: propongo que la cola se reenvíe a un endpoint nuevo del servidor de Wave (cloud_api.py) que el Mac reenvía a Astral.  Desktop: el proceso main (desktop/main.cjs) captura uncaughtException, unhandledRejection y render-process-gone. preload.cjs abre un canal IPC protegido con trusted() para los errores del renderer y el buzón. Token con safeStorage.  Pendiente: el contrato de Astral no está en local. No he marcado tasks.md porque el modo plan no deja editar.
- [ ] Archivos: ios/Wave/WaveApp.swift, ios/project.yml, desktop/main.cjs, desktop/preload.cjs, desktop/ui/app.js, desktop/ui/navigation.js, desktop/ui/index.html, desktop/test/smoke.cjs, cloud_api.py, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/tasks.md, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/handoff.md

## 5. Revisión
- [ ] Revisar los cambios
