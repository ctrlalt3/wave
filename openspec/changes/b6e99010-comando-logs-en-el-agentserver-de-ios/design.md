# Diseño — Comando logs en el AgentServer de iOS

Ticket b6e99010. Este documento fija el contrato del comando `logs`, el buffer `AgentLog` y los productores de eventos. t2 y t3 deben cumplirlo; t2 comprueba al terminar que el código coincide con este documento.

## Alcance y dependencias

- `AgentServer` y el target `WaveAgent` viven en b462fbf8, que aún no está en main. t2–t5 esperan a que esa rama se fusione y a rebasar astral/b6e99010 sobre main. Este documento se puede escribir sin esperar.
- Solo se tocan `ios/WaveAgent/AgentLog.swift` (nuevo), `ios/WaveAgent/AgentServer.swift` y los tests. `ios/Wave/WavePlayer.swift` no se modifica.
- No se añaden `print`, `os_log` ni `Logger` en la app Wave.
- `ios/Wave.xcodeproj/project.pbxproj` solo se cambia ejecutando `ios/scripts/generate-project.py`. Nunca a mano. `generate-project.py` incluye `ios/WaveAgent/*.swift` con un glob, así que basta con crear `AgentLog.swift` y regenerar.
- Todo el código de la nueva funcionalidad va bajo `#if WAVE_AGENT`.

## Buffer `AgentLog`

- `final class AgentLog` con `init(capacity: Int)` y `static let shared = AgentLog(capacity: 500)`.
- Cada instancia genera su propio `boot` (UUID) al crearse.
- `seq` empieza en 1 y es monótono dentro de la instancia. No se reutiliza al desbordar.
- Entrada: `seq: Int`, `t: Double` (epoch en segundos), `level: "info" | "error"`, `source: "server" | "conn" | "cmd" | "player"`, `msg: String` truncado a 1 KB.
- Protegido con `NSLock`. Es seguro entre la cola del servidor y el MainActor.
- Cuando el buffer está lleno se descarta la entrada más antigua.
- `primerSeq` y `últimoSeq` se calculan sobre lo retenido. Si el buffer está vacío, `últimoSeq = 0` y `primerSeq = 1`.

## Protocolo `logs`

Petición: `{"cmd":"logs","since"?:Int,"limit"?:Int,"boot"?:String}`

Reglas:

1. **Con `since`**: devuelve las entradas con `seq > since`, de la más antigua a la más reciente, hasta `limit`.
2. **Sin `since`**: devuelve las últimas `limit` entradas (la cola más reciente), también en orden ascendente.
3. **`next`**: `seq` de la última entrada devuelta. Si no se devuelve ninguna: `since`, o `0` si no hay `since` y el buffer está vacío.
4. **`since` negativo**: se normaliza a `0` antes de aplicar el resto de reglas (no es error ni activa `dropped` por sí solo).
5. **Reinicio**: si `boot` viene y no coincide con el de la instancia, o si `since > últimoSeq`, se trata como `since = 0` (desde la más antigua, hasta `limit`) y `dropped = true`. Se aplica también con el buffer vacío (`últimoSeq = 0`): `boot` distinto devuelve `entries = []`, `next = 0`, `dropped = true`; `since > 0` igual. Con `since = 0` y `boot` ausente o igual no hay reinicio.
6. **Desbordamiento**: `dropped = true` también si, tras normalizar, `since < primerSeq - 1`. Con el buffer vacío `primerSeq - 1 = 0`, así que no se cumple. En cualquier otro caso, `dropped = false`.
7. **`limit`**: por defecto 100. Si `limit > 500` se recorta a 500.

Respuesta: `{"ok":true,"entries":[{"seq","t","level","source","msg"}],"next":Int,"dropped":Bool,"boot":String}`

Errores (formato existente `{"ok":false,"error":"<código>"}`):

- `since`, `limit` o `boot` de tipo inválido (no entero o no string, según el caso): `invalid_json`. Lo produce el `Decodable`.
- `limit < 1`: `invalid_limit`.

## Productores de eventos

Nivel y fuente fijos para cada evento:

| Evento | level | source | Dónde |
|---|---|---|---|
| Listener arrancado | info | server | `listen()` |
| `try? NWListener(...)` devuelve nil | error | server | `listen()`, antes de `retry()` |
| Estado `.failed` del listener | error | server | handler de estado |
| Rechazo por `maxConnections` | error | conn | `accept` |
| Cierre por idle timeout | info | conn | timeout de conexión |
| Conexión `.failed` | error | conn | handler de estado de la conexión |
| Línea demasiado larga (`line_too_long`) | error | cmd | `receive()` |
| `invalid_json` | error | cmd | `handle()` con cmd «?» y sin cuerpo |
| `unknown_cmd` | error | cmd | `handle()` con el literal fijo `unknown_cmd`, nunca el valor recibido |
| Error de cualquier otro cmd | error | cmd | `handle()` con el código fijo |
| Éxito de cmd distinto de `state` y `logs` | info | cmd | `handle()` con el nombre de cmd conocido |
| `player.$error` cambia a no nil | error | player | suscripción (ver abajo) |

Reglas adicionales:

- **Conexiones normales no se registran.** No se registran la apertura (`accept`) ni el cierre normal (`.cancelled`). Así un cliente que sondea con `nc` no llena el buffer.
- **`state` y `logs` que terminan bien no se registran.** Sus errores sí.
- **El éxito de los demás cmd (p. ej. `act`) sí se registra** como info/cmd. Un cliente que los sondee llenará el buffer; es una decisión consciente y la exención no se amplía. Nota para t3: probar que un cmd sondeado distinto de `state`/`logs` añade una sola entrada por petición.
- **Código de error fijo.** En `act` «play», el error de `WavePlayer` se registra como código fijo `play_failed`, nunca como texto libre. El error puede venir de una reproducción anterior, así que no se trata como error de la petición actual.
- **Nunca el valor de `cmd` recibido** en `unknown_cmd` ni en `invalid_json`.

### Suscripción a `player.$error`

- `AnyCancellable?` guardado como `@MainActor private var`.
- `start()` es `nonisolated` y llama a `Task { @MainActor in subscribeOnce() }`. `subscribeOnce()` crea la suscripción solo si aún no existe.
- La suscripción va fuera de `queue`. `start()` puede llamarse varias veces (`WaveApp` lo hace en cada `onChange` de `scenePhase`) y nunca duplica la suscripción ni las entradas.
- Pipeline: `.removeDuplicates()` y descartar `nil`. Sin `dropFirst`.
- `$error` emite en `willSet`, así que el valor que llega al `sink` es el nuevo. Se usa ese valor y no se lee la propiedad.
- El valor se sanea antes de `append` (ver Privacidad).

## Privacidad

- Nunca se registran tokens, cuerpos de petición ni URLs completas.
- Si `player.error` contiene una URL, solo se registra el host.
- Todo texto que pase al buffer se trunca a 1 KB.
- El texto libre del cliente (`cmd` y cualquier valor de la petición) no entra en `msg`.

## Tests (t4)

- `AgentLogTests` usa siempre instancias nuevas con `AgentLog(capacity:)`.
- `AgentServer.handle(_:log:)` y `respond(_:log:)` reciben el log con valor por defecto `.shared`. Los tests pasan su propia instancia.
- Casos: cola sin `since`, paginación con `limit` menor que lo pendiente, desbordamiento con `dropped`, `since` mayor que el último, `boot` distinto, `limit` inválido y recortado, truncado a 1 KB, saneado de URL a host, dos `start()` que no duplican entradas, fallo del listener y `line_too_long` registrado desde `receive()`, `unknown_cmd` sin el valor recibido.
- Los tests con conexiones reales (`exchange`) no afirman `seq` ni `next` exactos sobre `.shared`.

## Decisiones pendientes de t2

- Formato de `t`: epoch en segundos (Double). No estaba fijado en el plan.
- `since` negativo: ya tiene regla propia (regla 4); no queda pendiente.
