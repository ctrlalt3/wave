# Tareas — 6f2cdb4c-wave-desplegar-el-relay-de-reportes-en-e

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] relay_denied cloud_api.py (rama 87035854)
- [ ] /api/relay/errors
- [ ] RELAY_ITEM_MAX RELAY_MAX_ITEMS
- [ ] sounddrop.service.d auth.conf
- [ ] nginx-backup-wave
- [ ] ProxyFix x_for=1 app.py
- [ ] WAVE_RELAY_URL astral-relay.cjs
- [ ] /v1/updates/ack astral-reporter.cjs
- [ ] tulopetas.duckdns.org/wave/

## 3. Código
- [x] t1 Artefactos openspec: diseño del despliegue y delta de spec · openspec/changes/6f2cdb4c-wave-desplegar-el-relay-de-reportes-en-e/design.md + openspec/changes/6f2cdb4c-wave-desplegar-el-relay-de-reportes-en-e/specs/relay-deploy/spec.md · verify: openspec validate 6f2cdb4c-wave-desplegar-el-relay-de-reportes-en-e pasa
- [x] t2 Plantillas nginx y drop-in systemd del relay (dep: t1) · deploy/relay/nginx/relay-zone.conf + deploy/relay/nginx/relay-wave-prefix.conf + deploy/relay/nginx/relay-root.conf + deploy/relay/sounddrop-relay.conf · verify: Si hay docker: docker run --rm con nginx:stable y nginx -t sobre un nginx.conf mínimo que haga include de los tres snippets. Si no, revisión: grep confirma limit_req_status 429, client_max_body_size 256k y que no hay tokens.
- [x] t3 deploy/relay/deploy.sh: copia previa, instalación, recarga y rollback (dep: t1, t2) · deploy/relay/deploy.sh · verify: bash -n deploy/relay/deploy.sh; shellcheck deploy/relay/deploy.sh si está instalado; deploy.sh --dry-run en local lista los pasos sin sudo ni escrituras
- [x] t4 check_relay.py: verificador remoto y su test con servidor falso (dep: t1) · deploy/relay/check_relay.py + tests/test_check_relay.py · verify: python3 -m unittest tests.test_check_relay -v (sin Flask)
- [x] t5 Runbook de despliegue y documentación (dep: t2, t3, t4) · deploy/relay/README.md + README.md · verify: Revisión: cada comando del runbook existe en deploy/relay/; no hay valores de token; los enlaces resuelven
- [ ] t6 Verificación final (dep: t1, t2, t3, t4, t5) · verify: python3 -m unittest tests.test_check_relay -v y bash -n deploy/relay/deploy.sh en verde; openspec validate pasa; grep de secretos vacío; resultado anotado en handoff.md

## 4. Revisión
- [x] Revisar los cambios
