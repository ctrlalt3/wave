# Tareas — 7195995b-wave-ios-release-envio-de-reportes-opt-i

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] AstralRelaySender.configured
- [ ] RELAY_TOKEN
- [ ] WAVE_RELAY_URL
- [ ] relay_denied
- [ ] api/relay/errors
- [ ] api/relay/updates
- [ ] WaveKeychain
- [ ] installCrashCapture
- [ ] wave.settings.expanded.acerca
- [ ] astralToken
- [ ] client_max_body_size
- [ ] WAVE_AUTH_ENFORCE

## 3. Código
- [x] t1 Merge local de astral/87035854 y astral/a3c46687 · cloud_api.py + tests/test_cloud_relay.py + desktop/astral-relay.cjs + ios/Wave/AstralRelaySender.swift + ios/Wave/AstralReporter.swift + ios/project.yml · verify: grep -n 'api/relay/errors' cloud_api.py da resultado; existen ios/Wave/AstralRelaySender.swift y desktop/astral-relay.cjs; .venv/bin/python -m unittest tests.test_cloud_relay -v y cd desktop && npm test pasan
- [x] t2 design.md y delta de spec: opt-in en Release (dep: t1) · openspec/changes/7195995b-wave-ios-release-envio-de-reportes-opt-i/design.md + openspec/changes/7195995b-wave-ios-release-envio-de-reportes-opt-i/specs/error-reporting/spec.md · verify: openspec validate 7195995b-wave-ios-release-envio-de-reportes-opt-i da válido
- [x] t3 iOS: configuración del relay en Release desde el Keychain y opt-in (dep: t2) · ios/Wave/AstralRelaySender.swift + ios/Wave/AstralReporter.swift + ios/Shared/WaveServer.swift + ios/WaveTests/AstralReporterTests.swift · verify: cd ios && xcodegen generate && xcodebuild -configuration Release -destination generic/platform=iOS CODE_SIGNING_ALLOWED=NO build OK; xcodebuild build-for-testing compila; PlistBuddy: RELAY_TOKEN vacío en el .app de Release
- [x] t4 iOS: sección de ajustes «Informes de errores» (dep: t3) · ios/Wave/ReportingSettingsSection.swift + ios/Wave/WaveApp.swift · verify: xcodebuild build OK; en el simulador, Ajustes muestra la sección; al activarla con el token se guarda en el Keychain y al desactivarla la cola queda vacía
- [x] t5 iOS: avisos /v1/updates vía relay con ack en Release (dep: t3) · ios/Wave/AstralRelaySender.swift + ios/WaveTests/AstralReporterTests.swift · verify: Test con un URLProtocol falso: con opt-in hace GET y luego ack con {ids}; sin opt-in no hay ninguna petición; xcodebuild build-for-testing compila
- [x] t6 Desktop: copiar el token de reportes para emparejar el iPhone (dep: t2) · desktop/main.cjs + desktop/preload.cjs + desktop/ui/app.js · verify: cd desktop && npm test pasa; en wave-debug (con el entorno limpio por D17) el botón aparece desactivado
- [x] t7 Runbook de despliegue del relay en el servidor público (dep: t1) · openspec/changes/7195995b-wave-ios-release-envio-de-reportes-opt-i/handoff.md · verify: Runbook en handoff.md con los comandos y los códigos esperados; contrastado contra los tests de tests/test_cloud_relay.py
- [x] t8 Verificación final (dep: t1, t2, t3, t4, t5, t6, t7) · openspec/changes/7195995b-wave-ios-release-envio-de-reportes-opt-i/handoff.md · verify: .venv/bin/python -m unittest discover tests -v OK; cd desktop && npm test OK; xcodebuild Release build OK; Info.plist de Release sin tokens; el relay queda vacío tras el ack

## 4. Revisión
- [x] Revisar los cambios
