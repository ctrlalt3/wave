# Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] _remote_authorized
- [ ] REMOTE_TOKEN_FILE
- [ ] function trusted(event)
- [ ] DEFAULT_SERVER
- [ ] configPath
- [ ] app.whenReady
- [ ] contextBridge.exposeInMainWorld
- [ ] WaveSettingsView
- [ ] enum WaveSection
- [ ] @AppStorage("wave.server")
- [ ] register_cloud_api(app, BASE_DIR
- [ ] tests/test_cloud_api.py
- [ ] proxy_set_header X-Real-IP

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] Contrato leído (~/Documents/Orca/Astral/.../ingest-contract.md): /v1/updates y ack filtran por `app`. Topología: el Mac (desktop) es el único que habla con 127.0.0.1:47821, y el token de Astral se queda en safeStorage y nunca sale del Mac. Usamos dos app distintas, «Wave Desktop» y «Wave iOS», así el ack de una no borra el aviso de la otra. Relevo en un módulo nuevo, report_relay.py, registrado en app.py. Exige un token propio, RELAY_TOKEN, creado como REMOTE_TOKEN (app.py:942). Límites: cuerpo de 16 KB, tope de 200 informes, TTL de 7 días con purga, límite por IP (X-Real-IP) y bloqueo tras tokens erróneos. Ida: el iPhone, con su cola en disco, hace POST /api/relay/report. El main del desktop sondea cada 60 s si está activo, envía a /v1/report y borra lo enviado en el servidor. Vuelta: el desktop publica /v1/updates?app=Wave iOS. El iPhone avisa una vez y hace ack al relevo. El desktop reenvía ese ack. Desktop: uncaughtException, rejection, render-process-gone e IPC trusted(). Tests: pytest del relevo y smoke.cjs. No he marcado tasks.md porque el modo plan no deja.
- [ ] Archivos: report_relay.py, app.py, tests/test_report_relay.py, ios/Wave/AstralReporter.swift, ios/Wave/WaveApp.swift, ios/project.yml, desktop/astral.cjs, desktop/main.cjs, desktop/preload.cjs, desktop/ui/app.js, desktop/ui/navigation.js, desktop/ui/index.html, desktop/test/smoke.cjs, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/tasks.md, openspec/changes/25800469-deteccion-de-errores-y-buzon-de-sugerenc/handoff.md

## 5. Revisión
- [ ] Revisar los cambios
