# Tareas — a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] astral/87035854
- [ ] api/relay/errors
- [ ] relay_denied
- [ ] AstralReporter.updates
- [ ] AstralRelaySender.configured
- [ ] v1/updates/ack
- [ ] wave:astral-ack
- [ ] RELAY_TOKEN
- [ ] WAVE_RELAY_URL
- [ ] astral-relay.cjs poll

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Merge local de astral/87035854 (reporter y relay) · verify: grep -n 'api/relay/errors' cloud_api.py devuelve resultado; ls ios/Wave/AstralRelaySender.swift desktop/astral-relay.cjs existen; python3 -m unittest tests.test_cloud_relay -v y cd desktop && npm test pasan
- [ ] t2 design.md y delta de spec del aviso vía relay (dep: t1) · openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/design.md + openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/specs/error-reporting/spec.md · verify: openspec validate a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a da válido
- [ ] t3 Endpoints /api/relay/updates en cloud_api.py con tests (dep: t2) · cloud_api.py + tests/test_cloud_relay.py · verify: python3 -m unittest tests.test_cloud_relay tests.test_cloud_api -v pasa con casos 401/404/413/429 y PUT→GET→ack→forwarded→vacío
- [ ] t4 Desktop: el poller refleja /v1/updates en el relay y reenvía los acks (dep: t2) · desktop/astral-relay.cjs + desktop/test/astral-relay.test.cjs · verify: cd desktop && npm test pasa; un test nuevo cubre el PUT, el reenvío de ack, forwarded, y que no hay forwarded si Astral responde 5xx
- [ ] t5 iOS: fetch y ack de avisos por el relay (dep: t2) · ios/Wave/AstralRelaySender.swift + ios/Wave/AstralReporter.swift + ios/WaveTests/AstralReporterTests.swift · verify: xcodebuild test -scheme Wave en el simulador pasa; en el Info.plist del .app de xcodebuild -configuration Release build no hay valor para RELAY_TOKEN ni ASTRAL_TOKEN
- [ ] t7 Verificación final de punta a punta (dep: t1, t2, t3, t4, t5) · openspec/changes/a3c46687-wave-ios-aviso-de-mejoras-v1-updates-y-a/handoff.md · verify: python3 -m unittest discover tests -v, cd desktop && npm test y xcodebuild test pasan; grep -r ASTRAL_TOKEN en el .app de Release sale vacío; GET /api/relay/updates queda vacío tras forwarded

## 5. Revisión
- [ ] Revisar los cambios
