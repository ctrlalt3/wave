# Handoff — 7195995b-wave-ios-release-envio-de-reportes-opt-i

## Análisis — Orquestador Backend (2026-12-11)
Este ticket depende de dos ramas que no están en astral/7195995b: astral/87035854 (relay POST/GET/ack de /api/relay/errors y AstralRelaySender solo en Debug) y astral/a3c46687 (/api/relay/updates con ack, a medio hacer). Primero hay que hacer un merge local de ambas. Diseño para Release: un ajuste «Enviar informes de errores» en iOS, apagado por defecto. Al activarlo, la persona pega el RELAY_TOKEN, que Wave desktop puede copiar. El token se guarda en el Keychain mediante WaveKeychain y nunca va en el Info.plist. El endpoint es el servidor ya configurado (WaveServer.key), así que en Release no hace falta WAVE_RELAY_URL. La autenticación sigue siendo D14 (Bearer del dispositivo y X-Relay-Token), por lo que el servidor no cambia. Si la persona desactiva el ajuste, se borran el token y la cola. Los avisos de /v1/updates y su ack usan el mismo opt-in. El despliegue en tulopetas.duckdns.org (RELAY_TOKEN en el entorno, client_max_body_size en nginx, reinicio y pruebas…

## Implementación (2026-12-11)
- t1: rama con 87035854 y a3c46687 ya fusionadas (feature/dj-harmonic-descargas).
- iOS: `ReportingOptIn` + `AstralRelaySender.configured(defaults:info:)` en `ios/Wave/AstralRelaySender.swift` (token en Keychain, cuenta `relay|<host>`; xcconfig solo Debug y con prioridad); `AstralReporter` ya no depende de `#if DEBUG` para el relay y su `relay` es un cierre evaluado en cada uso (el ajuste se aplica sin reiniciar); sección `ReportingSettingsSection` en Ajustes, antes de «Wave para iOS». Desactivar borra token y cola.
- Desktop: botón «Copiar código de informes del iPhone» (`wave:relay-copy`); copia `RELAY_TOKEN` al portapapeles sin pasarlo a la interfaz; desactivado si no hay token.
- Tests: Python 249 OK, `npm test` 159 OK, `openspec validate` válido, Debug y Release `CODE_SIGNING_ALLOWED=NO` compilan. Tests iOS nuevos (`ReportingOptInTests`) compilados, no ejecutados (Keychain/simulador).
- Verificación pendiente (simulador/Keychain/Electron): la sección aparece en Ajustes; activar con token lo guarda y desactivar vacía la cola; botón de Wave desktop con y sin RELAY_TOKEN.

## Runbook de despliegue del relay (t7, NO ejecutado)
Servidor público tulopetas.duckdns.org. Códigos contrastados con `tests/test_cloud_relay.py`.
1. En el entorno del servicio (o `.env` junto a la app) define `RELAY_TOKEN` (iPhone: errores y avisos) y `RELAY_PUBLISH_TOKEN` (desktop: publicar avisos), valores aleatorios distintos (`openssl rand -hex 32`). Sin `RELAY_TOKEN` todas las rutas dan 404.
2. nginx: `client_max_body_size 300k;` en el server de Wave (el relay admite 256 KB por error; más da 413). `nginx -t && systemctl reload nginx`.
3. Mantén `WAVE_AUTH_ENFORCE` como esté: con él activo hace falta además el Bearer del dispositivo (la app ya lo envía).
4. Reinicia el servicio de Wave.
5. Pruebas (H = `-H "X-Relay-Token: $RELAY_TOKEN"`, más `-H "Authorization: Bearer <dispositivo>"` si hay enforce):
   - sin cabecera: `curl -i https://HOST/api/relay/errors` → 401 (404 si RELAY_TOKEN no se cargó).
   - `curl -i -X POST H -H 'Content-Type: application/json' -d '{"title":"t","message":"m"}' https://HOST/api/relay/errors` → 201.
   - `curl -i H https://HOST/api/relay/errors` → 200 con el error; `POST …/errors/ack` con `{"ids":["<id>"]}` → 200 y el siguiente GET viene vacío.
   - cuerpo mayor de 256 KB → 413; cola llena → 429; JSON inválido o sin campos → 400.
   - avisos: `GET …/api/relay/updates` con el token del iPhone → 200; `PUT` solo con el token de publicación (con el del iPhone → 401).
6. Tras la prueba deja el relay vacío (ack de lo creado).
