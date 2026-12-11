# Tareas — a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] AstralReporter.updates
- [ ] v1/updates/ack
- [ ] api/relay/errors
- [ ] relay_denied
- [ ] AstralRelaySender.configured
- [ ] wave:astral-ack
- [ ] getUpdates
- [ ] RELAY_TOKEN
- [ ] WAVE_RELAY_URL
- [ ] scenePhase .active AstralReporter.shared.flush
- [ ] relay-wave-prefix.conf

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Traer la rama 87035854 (reporter y relay) a esta rama · verify: grep -n "api/relay/errors" cloud_api.py y ls ios/Wave/AstralRelaySender.swift existen; python3 -m unittest tests.test_cloud_relay -v pasa; cd desktop && npm test pasa
- [ ] t2 Artefactos openspec: diseño y delta de spec del aviso vía relay (dep: t1) · openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/design.md + openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/specs/error-reporting/spec.md · verify: openspec validate a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a da válido; los escenarios SHALL cubren 401, 404 sin RELAY_TOKEN, peek→ack→reenvío→vacío
- [ ] t3 Relay de avisos en cloud_api.py con tests (dep: t2) · cloud_api.py + tests/test_cloud_relay.py · verify: python3 -m unittest tests.test_cloud_relay tests.test_cloud_api -v pasa, con casos nuevos de 401/404/413/429 y del ciclo PUT→GET→ack→forwarded→vacío
- [ ] t4 Desktop: el poller refleja /v1/updates en el relay y reenvía los acks (dep: t2) · desktop/astral-relay.cjs + desktop/test/astral-relay.test.cjs · verify: cd desktop && npm test pasa; un test nuevo en astral-relay.test.cjs comprueba PUT de updates, reenvío de ack y forwarded, y que no hay forwarded si Astral falla
- [ ] t5 iOS: leer avisos y hacer ack por el relay en el iPhone real (dep: t2) · ios/Wave/AstralRelaySender.swift + ios/Wave/AstralReporter.swift + ios/WaveTests/AstralReporterTests.swift · verify: xcodebuild test -scheme Wave en el simulador pasa; xcodebuild -configuration Release build y el Info.plist del .app no tiene valor para RELAY_TOKEN ni ASTRAL_TOKEN
- [ ] t6 iOS: mostrar el aviso de mejoras al volver a primer plano (dep: t5) · ios/Wave/WaveApp.swift · verify: En el simulador con el relay local (python3 app.py y RELAY_TOKEN), un aviso publicado aparece al activar la app; al cerrarlo, GET /api/relay/updates lo devuelve en acked
- [ ] t7 Verificación final de punta a punta (dep: t1, t2, t3, t4, t5, t6) · verify: python3 -m unittest discover tests -v, cd desktop && npm test y xcodebuild test pasan; grep -r ASTRAL_TOKEN en el .app de Release sale vacío; el relay queda vacío tras forwarded

## 5. Revisión
- [ ] Revisar los cambios
