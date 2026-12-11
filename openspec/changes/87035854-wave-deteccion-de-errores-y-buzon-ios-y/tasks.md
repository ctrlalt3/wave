# Tareas — 87035854-wave-deteccion-de-errores-y-buzon-ios-y

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [x] ingest-contract.md en el repo de Astral: payload, campos, /v1/updates, ack, cabecera del token (línea 64)
- [x] ErrorIngestServer 127.0.0.1:47821 rutas y respuestas
- [x] app.on('before-quit' desktop/main.cjs
- [x] contextBridge.exposeInMainWorld('wave' desktop/preload.cjs
- [x] window.onerror|unhandledrejection desktop/ui
- [x] app.getPath('userData') desktop/main.cjs
- [x] @main struct WaveApp ios/Wave/WaveApp.swift scenePhase
- [x] URLSession ios/Wave cliente del servidor (WaveAuth, ServerLibrary)
- [x] register_cloud_api cloud_api.py Blueprint('cloud') rutas
- [x] tests/test_cloud_api.py setUp test_client
- [x] _get_remote_token app.py lectura de .env
- [x] configFiles xcconfig ios/project.yml

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [ ] t1 Artefactos openspec: diseño y delta de spec · openspec/changes/87035854-wave-deteccion-de-errores-y-buzon-ios-y/design.md + openspec/changes/87035854-wave-deteccion-de-errores-y-buzon-ios-y/specs/error-reporting/spec.md · verify: openspec validate 87035854-wave-deteccion-de-errores-y-buzon-ios-y pasa
- [ ] t2 Relay en cloud_api.py con RELAY_TOKEN, límites y TTL (dep: t1) · cloud_api.py + .env.example + tests/test_cloud_relay.py · verify: python3 -m unittest tests.test_cloud_relay tests.test_cloud_api -v
- [x] t3 desktop/astral-reporter.cjs: cola, envío local, updates y ack (dep: t1) · desktop/astral-reporter.cjs + desktop/main.cjs + desktop/package.json + desktop/test/astral-reporter.test.cjs · verify: cd desktop && npm test
- [ ] t4 Renderer desktop: captura de errores y aviso de mejoras (dep: t3) · desktop/preload.cjs + desktop/ui/app.js · verify: npm test y npm run test:smoke. Con wave-debug, un wave_eval que lanza un error lo deja en la cola, y el aviso se ve en wave_screenshot.
- [ ] t5 iOS AstralReporter: cola en disco y envío solo en DEBUG (dep: t1) · ios/Wave/AstralReporter.swift + ios/Wave/WaveApp.swift + ios/WaveTests/AstralReporterTests.swift · verify: cd ios && xcodegen generate && xcodebuild test -scheme Wave -destination 'platform=iOS Simulator,name=iPhone 16'
- [ ] t6 iOS en iPhone real: envío al relay con xcconfig local solo en Debug (dep: t2, t5) · ios/project.yml + ios/Config/Local.xcconfig.example + .gitignore + ios/Wave/AstralRelaySender.swift · verify: xcodebuild -configuration Release build. El Info.plist del .app de Release no tiene ni RELAY_TOKEN ni ASTRAL_TOKEN con valor, y xcodebuild test pasa.
- [ ] t7 desktop/astral-relay.cjs: poller peek → reenvío → ack (dep: t2, t3) · desktop/astral-relay.cjs + desktop/test/astral-relay.test.cjs + desktop/main.cjs + desktop/package.json · verify: cd desktop && npm test
- [ ] t8 Verificación final, grep de secretos y prueba de punta a punta en local (dep: t1, t2, t3, t4, t5, t6, t7) · verify: Todo verde, el grep sin hallazgos y el ciclo completo comprobado en local. El resultado se deja en handoff.md.

## 5. Revisión
- [ ] Revisar los cambios
