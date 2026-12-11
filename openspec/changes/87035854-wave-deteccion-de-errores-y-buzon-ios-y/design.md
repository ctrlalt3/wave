# Diseño — Reporter de errores hacia Astral y buzón de mejoras

Estado: borrador de t1. Ámbito: repo de Wave (`server/`, `desktop/`, `ios/`). Astral no cambia: ErrorIngestServer sigue en `127.0.0.1:47821` y no se expone en la LAN.

## Decisiones

- **D1 Proyecto.** El ticket se ejecuta en Wave. t1–t6 corren solo en un worktree de Wave creado desde `main`, en la rama del ticket. Este worktree de Astral no recibe código.
- **D2 Astral intacto.** `ErrorIngestServer` escucha solo en `127.0.0.1:47821`. El Mac no se expone en la LAN.
- **D3 Token de Astral.** Según `ingest-contract.md:64`: el envío directo a Astral solo existe en `#if DEBUG` (simulador) y en el desktop en local. El token se lee de config local o del entorno, nunca del repo ni del bundle de release. El grep de t6 lo comprueba.
- **D4 iPhone real.** Cola en el dispositivo → endpoint relay en `server/` de Wave, con la autenticación de Wave ya existente (sin token de Astral en el iPhone) → `desktop/` del Mac recoge del relay y reenvía a `127.0.0.1:47821` con el token. Viaja solo el payload del contrato, ≤256 KB. Las notas solo se incluyen si las escribe el usuario.
- **D5 Aviso de mejoras.** `/v1/updates` y ack existen solo en iOS en DEBUG/simulador y en desktop. En el iPhone real queda diferido.
- **D6 Solo lectura.** Este rol no marca `tasks.md`; lo hace el orquestador.
- **D7 Auth del relay (corregido por D14).** `cloud_api.py` no está sin auth: `register_auth` (`auth.py:118`, registrado en `app.py:36`) instala un `before_request` global. Con `WAVE_AUTH_ENFORCE=1` en producción, toda petición del relay necesita el Bearer de dispositivo de Wave. Por eso el relay exige dos cabeceras: `Authorization: Bearer <device token>` (iOS con `WaveAuth`, desktop con `deviceToken` de `main.cjs:517`) y `X-Relay-Token`. El secreto `RELAY_TOKEN` se lee de `os.environ` o `.env` y se declara vacío en `.env.example`. No se reutilizan `REMOTE_TOKEN` ni el token de Astral. La comparación usa `hmac.compare_digest`. Las rutas no van en exempt.
- **D8 Límites.** Cada ítem por encima de 256 KB se rechaza con `413` (`request.content_length`). Se guardan solo los campos del contrato. Tope de 200 ítems u 8 MB; al superarlo, `429`. TTL de 7 días, purgado al escribir. Persistencia en `.wave-cloud` con `atomic()` y el `RLock` existentes. El POST del relay rechaza con `400` si faltan `message` o `title`.
- **D9 Semántica peek/ack.** Cada ítem recibe un `id` (uuid) generado por el servidor. El ciclo es GET (peek) → reenvío a `127.0.0.1:47821` → POST ack con los ids. Solo se hace ack de lo que Astral respondió con `2xx`, o con `400`/`413` (definitivos, ver D16). Si falla el reenvío, el ítem queda y se reintenta. El desktop guarda en su cola local los ids ya reenviados para no duplicar si el ack se pierde.
- **D10 Sondeo del desktop.** `astral-relay.cjs` arranca solo si están `ASTRAL_TOKEN`, `RELAY_TOKEN` y `WAVE_RELAY_URL`. Si falta alguno, no sondea. Sondea al arrancar y luego cada 5 min. Ante `404` o error aplica backoff exponencial hasta 30 min, sin logs ruidosos. El timer se para en `before-quit` (`main.cjs`).
- **D11 Token en el iPhone real.** `RELAY_TOKEN` sale de un xcconfig local no versionado (gitignore). Se inyecta en `Info.plist` solo en Debug. En Release queda vacío y el envío por relay se desactiva.
- **D12 Empaquetado.** t3 añade `desktop/astral-reporter.cjs` a `build.files` de `desktop/package.json`.
- **D13 Verificación.** t5 se verifica solo con el servidor Flask en local. Nadie despliega.
- **D14 Auth (decisión del jefe de proyecto).** Ver D7: el relay pide Bearer de dispositivo y `X-Relay-Token`. Con `RELAY_TOKEN` vacío, responde `404` aunque haya Bearer. Test con `register_auth(enforce=True)`: sin Bearer, `401`; Bearer sin `X-Relay-Token`, `401`; con ambos, `200`.
- **D15 Limpieza antes de encolar.** Desktop (t3) e iOS (t5) pasan `message`, `stack`, `logs` y `extra` por `redact()` antes de escribir en la cola. `redact()` oculta los valores de `ASTRAL_TOKEN` y `RELAY_TOKEN`, el `Bearer`/`Authorization`, `X-Relay-Token`, `token=` y `password=` en query strings, y sustituye el home del usuario por `~`. `logs` no viaja por el relay. Desktop usa el `redact()` de `desktop/mcp/logs.cjs:26`.
- **D16 Reintentos (t7).** `400`/`413` son definitivos: se hace ack y se descarta con registro local. Un `401` o `429` corta el lote. Los reenvíos se espacian para quedar por debajo de 60 peticiones/min (`ingest-contract.md:8`).
- **D17 Entorno de wave-debug (t4).** `desktop/mcp/server.cjs` quita `ASTRAL_TOKEN`, `RELAY_TOKEN` y `WAVE_RELAY_URL` del entorno de la app lanzada, salvo que `WAVE_MCP_REAL_SERVICES=1`. Así una sesión aislada no envía a Astral real.
- **D18 Colas acotadas (t3, t5).** No se captura si no hay canal habilitado (Release sin `RELAY_TOKEN`; desktop sin token). Las colas de iOS y desktop se limitan a 100 ítems o 1 MB, con TTL de 7 días.

## Contrato del payload

El payload se copia de `ingest-contract.md` del repo de Astral. Ese archivo no es accesible desde este worktree, así que esta sección queda como **pendiente de verificar** (ver `handoff.md`). Campos que el diseño usa: `message` (obligatorio), `title` (obligatorio), `stack`, `logs` (no viaja por relay), `extra`, y `id` asignado por el relay. Límite: ≤256 KB por ítem. Cabecera del token de Astral según `ingest-contract.md:64`.

## Relay (server/)

| Ruta | Método | Cabeceras | Respuesta |
|---|---|---|---|
| relay de errores | POST | Bearer + `X-Relay-Token` | `201` con `id`; `400` sin `message`/`title`; `413` >256 KB; `429` tope; `404` si no hay `RELAY_TOKEN` |
| peek | GET | Bearer + `X-Relay-Token` | lista de ítems vivos (sin purgados) |
| ack | POST | Bearer + `X-Relay-Token` | elimina los ids indicados |

Persistencia en `.wave-cloud` con `atomic()` y el `RLock` existentes. Tests en `tests/test_cloud_relay.py`, estilo de `test_cloud_api.py`.

## Riesgos abiertos

- El contrato de `ingest-contract.md` no se pudo leer aquí; los campos y códigos de respuesta deben cotejarse antes de implementar t2–t7.
- Sin verificar en código: el nombre exacto de las rutas del relay (decidir en t2).
