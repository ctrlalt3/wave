# Diseño — aviso de mejoras en el iPhone real vía relay

## Contexto
El iPhone no puede hablar con Astral (no lleva `ASTRAL_TOKEN`). El desktop sí. El relay de Wave (`cloud_api.py`, VPS) hace de buzón entre ambos: ya sirve para errores (`/api/relay/errors`, rama 87035854) y ahora también para avisos de mejoras.

Flujo:
1. En cada sondeo, `astral-relay.cjs` lee `/v1/updates` de Astral (sin ack) y hace `PUT /api/relay/updates` con la lista completa de no vistas.
2. El iPhone lee `GET /api/relay/updates` y, al verlo, hace `POST /api/relay/updates/ack`.
3. El desktop lee los acks pendientes, reenvía a Astral `/v1/updates/ack` solo los ids permitidos y confirma `forwarded` o `rejected` en el relay.

## Decisiones
- **Ack global por token.** «Vista en un dispositivo = vista en todos». El desktop mantiene su ack al cerrar el toast (`app.js:437`). Lo que Astral ya no devuelve desaparece del relay en el siguiente PUT. Un aviso puede verse en ambos dispositivos si los dos lo abren antes del ack. No hay ack por dispositivo.
- **Supuesto sobre Astral:** el ack de `/v1/updates/ack` es global por `ASTRAL_TOKEN`. `ingest-contract.md` (repo de Astral) no se toca; los tests simulan Astral.
- **Almacén aparte:** `cloud/relay-updates.json` (avisos y acks), bajo el mismo lock que `relay.json`. Nunca se mezcla con `relay.json`, para que `GET /api/relay/errors` no devuelva avisos ni `cycle()` los reenvíe a `/v1/errors`.
- **Lista blanca de campos** `{id, title, message, date?}`. El desktop mapea explícitamente y nunca publica `body.updates` tal cual. El servidor rechaza con 400 las claves desconocidas en el PUT y el GET solo devuelve esos campos.
- **Reenvío de acks con lista blanca.** El desktop solo reenvía a Astral los ids de su último `/v1/updates` que siguen sin ack. Los demás no generan llamada a Astral y se confirman como `rejected`. Si Astral no responde 2xx, no se marca `forwarded` y se reintenta en el siguiente sondeo.
- No cambia el valor por defecto de `WAVE_AUTH_ENFORCE`. Nada de desplegar nginx ni el servidor: la verificación es local (`python3 app.py`).

## Tokens
| Token | Dónde vive | Rutas |
|---|---|---|
| `RELAY_TOKEN` (`X-Relay-Token`) | servidor; iPhone solo en build Debug (D11) | `POST /api/relay/errors`, `GET /api/relay/updates`, `POST /api/relay/updates/ack` |
| `RELAY_PUBLISH_TOKEN` (`X-Relay-Token`) | variable de entorno o `.env` del servidor; config del desktop. Nunca en iOS ni en ningún `.app` | `PUT /api/relay/updates`, `GET /api/relay/updates/acks`, `POST /api/relay/updates/acks/confirm` |

Un helper `relay_denied(publish=True)` exige `RELAY_PUBLISH_TOKEN`: 404 si no está configurado, 401 si no coincide (`hmac.compare_digest`). El token del iPhone no abre rutas de publicación.

## Contrato
Todas las respuestas llevan `Cache-Control: no-store`.

- `PUT /api/relay/updates` (publish). Cuerpo `{"updates":[{"id","title","message","date"?}]}`. Reemplaza la lista publicada. Límites: ≤50 items, ≤64 KB de cuerpo, `id` 1–128 caracteres, `title` ≤120, `message` ≤1000, `date` ≤40, todos strings. Cuerpo grande: 413. Estructura, claves desconocidas o campos fuera de límite: 400. Los ids que dejan de venir en el PUT salen del relay. Responde `{"count":n}`.
- `GET /api/relay/updates` (`RELAY_TOKEN`). `{"updates":[{id,title,message,date?}]}`: solo avisos publicados sin ack.
- `POST /api/relay/updates/ack` (`RELAY_TOKEN`). Cuerpo `{"ids":[...]}`: lista no vacía de strings de 1–128 caracteres, máximo 50 ids, cuerpo ≤8 KB; si no, 400 o 413. Los ids que no están en la lista publicada se descartan en silencio. Responde `{"accepted":n}`. Un ack aceptado oculta el aviso en el GET y queda pendiente de reenvío.
- `GET /api/relay/updates/acks` (publish). `{"acks":[{"id"}]}` con los acks pendientes de confirmar.
- `POST /api/relay/updates/acks/confirm` (publish). Cuerpo `{"forwarded":[ids],"rejected":[ids]}` con los mismos límites que el ack. Marca el estado; los ids desconocidos se ignoran.

## Modelo de amenaza
- **Atacante con `RELAY_TOKEN`** (legible en el Info.plist Debug): puede leer avisos, hacer ack de ids publicados y enviar errores. No puede publicar, cambiar la lista, leer acks pendientes ni confirmarlos, ni hacer ack de ids ajenos a la lista publicada. Tampoco provoca llamadas a Astral con ids arbitrarios (lista blanca del desktop y del servidor). Su efecto máximo es ocultar avisos reales en todos los dispositivos (ack global); se acepta.
- **Avisos falsos / phishing:** solo `RELAY_PUBLISH_TOKEN` publica. El texto es contenido no confiable: el cliente (ticket 55f5e179) MUST mostrar los avisos como texto plano, sin enlaces, HTML ni Markdown interpretado.
- **Fuga de campos internos de Astral:** la lista blanca del desktop y el filtrado del servidor impiden que texto de tickets, stacks, rutas o emails lleguen al VPS.
- **Abuso de tamaño:** límites de items, ids y bytes; el PUT y el ack no crecen sin tope.
- **Archivos mezclados:** `relay-updates.json` separado; un test comprueba que tras un PUT `GET /api/relay/errors` sigue vacío.
- **Riesgo conocido, fuera de alcance:** `GET /api/relay/errors` y `POST /api/relay/errors/ack` (rama 87035854) siguen protegidos solo con `RELAY_TOKEN`; los cubre el ticket 77f42b04.

## Alcance
t1–t5 y t7. La interfaz del aviso en iOS (t6) es del ticket 55f5e179. iOS (t5) solo expone fetch y ack por el relay en `AstralReporter`/`AstralRelaySender`. `RELAY_TOKEN` sigue solo en Debug; el envío en Release es del ticket 7195995b.

## Verificación de tokens en iOS
Con PlistBuddy: en el `.app` de Release, `RELAY_TOKEN` y `WAVE_RELAY_URL` tienen valor vacío (la clave existe por `project.yml`); la clave `RELAY_PUBLISH_TOKEN` no existe en ningún `.app`, ni Debug ni Release. No se usa `grep` del literal `RELAY_TOKEN`: aparece en el código de `AstralRelaySender.swift`.
