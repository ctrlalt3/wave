# Diseño — envío de informes opt-in en Release (iOS)

- Ajuste «Enviar informes de errores» en Ajustes, apagado por defecto (`wave.reporting.enabled`).
- Al activarlo la persona pega el código de informes (RELAY_TOKEN); desktop lo copia con «Copiar código de informes del iPhone» sin exponerlo a la interfaz.
- El código se guarda en el Keychain con `WaveKeychain` (cuenta `relay|<host>`), nunca en Info.plist: en Release `RELAY_TOKEN` y `WAVE_RELAY_URL` siguen vacíos.
- Endpoint = servidor configurado (`WaveServer`) + `api/relay/errors`; autenticación D14 sin cambios (Bearer del dispositivo + `X-Relay-Token`). El servidor no cambia.
- Desactivar borra el código y la cola. Los avisos `/v1/updates` (relay `api/relay/updates` + ack) usan el mismo opt-in.
- Debug con xcconfig sigue funcionando y tiene prioridad sobre el opt-in.
