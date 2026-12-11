# Tareas — a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] api/relay/errors
- [ ] relay_denied
- [ ] RELAY_TOKEN
- [ ] RELAY_PUBLISH_TOKEN
- [ ] v1/updates/ack
- [ ] wave:astral-ack
- [ ] AstralRelaySender.configured
- [ ] AstralReporter.updates
- [ ] astral-relay.cjs poll
- [ ] WAVE_RELAY_URL
- [ ] MAX_CONTENT_LENGTH

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] t1 Merge local de astral/87035854 (reporter y relay) · cloud_api.py + desktop/astral-relay.cjs + ios/Wave/AstralRelaySender.swift + ios/Wave/AstralReporter.swift + ios/project.yml · verify: grep -n 'api/relay/errors' cloud_api.py devuelve resultado; existen ios/Wave/AstralRelaySender.swift y desktop/astral-relay.cjs; python3 -m unittest tests.test_cloud_relay -v y cd desktop && npm test pasan
- [x] t2 design.md y delta de spec: aviso vía relay, ack global y modelo de amenaza (dep: t1) · openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/design.md + openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/specs/error-reporting/spec.md · verify: openspec validate a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a da válido
- [x] t3 Endpoints /api/relay/updates en cloud_api.py con límites y tokens (dep: t2) · cloud_api.py + tests/test_cloud_relay.py · verify: python3 -m unittest tests.test_cloud_relay tests.test_cloud_api -v pasa con todos los casos nuevos
- [x] t4 Desktop: publicar /v1/updates en el relay y reenviar acks con lista blanca (dep: t2) · desktop/astral-relay.cjs + desktop/test/astral-relay.test.cjs · verify: cd desktop && npm test pasa. Tests nuevos: PUT, reenvío y forwarded, nada marcado como forwarded si Astral responde 5xx, y un id fuera de la lista que no genera ninguna llamada a Astral y queda rejected
- [x] t5 iOS: fetch y ack de avisos por el relay (dep: t2) · ios/Wave/AstralRelaySender.swift + ios/Wave/AstralReporter.swift + ios/WaveTests/AstralReporterTests.swift · verify: xcodebuild test -scheme Wave en el simulador pasa; en el Info.plist del .app de Release no hay RELAY_TOKEN, RELAY_PUBLISH_TOKEN ni ASTRAL_TOKEN
- [x] t7 Verificación final de punta a punta (dep: t1, t2, t3, t4, t5) · openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/handoff.md · verify: python3 -m unittest discover tests -v, cd desktop && npm test y xcodebuild test pasan; grep -r 'ASTRAL_TOKEN\|RELAY_PUBLISH_TOKEN' en el .app de Release sale vacío; GET /api/relay/updates queda vacío tras forwarded

## 5. Revisión
- [x] Revisar los cambios
- [x] r1 Revisión: t1, t3, t4, t5 y t7 siguen sin código en el diff; falta el merge local de astral/87035854 (la rama existe; astral-relay.cjs y AstralRelaySender.swift aún no están en esta rama) y todo lo que depende de él
- [x] r6 Revisión: GET /api/relay/errors y POST /api/relay/errors/ack usan relay_denied(publish=True) (rutas del desktop)
- [x] r5 Revisión: sigue sin código (solo documentación); t1 (merge local de astral/87035854), t3, t4, t5 y t7 pendientes; openspec validate sin ejecutar. No aprobar hasta implementarlas
- [x] r7 Revisión: relay_ack (POST /api/relay/errors/ack) exige RELAY_PUBLISH_TOKEN (cloud_api.py:403)
- [x] r8 Revisión: cycle() usa publishToken en api/relay/errors y errors/ack y solo corre si está configurado
- [x] r9 Revisión: tests de errors GET/ack con RELAY_PUBLISH_TOKEN (401 con RELAY_TOKEN, 404 sin token, 200 con publish); adaptados post_peek_ack y enforced_auth
