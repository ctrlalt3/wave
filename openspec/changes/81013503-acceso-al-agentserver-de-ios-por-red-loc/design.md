# Diseño — Acceso LAN al AgentServer (Bonjour + token)

Extensión **aditiva** del design.md de b462fbf8 (base: commit `311c20f`, rama `astral/b462fbf8`; t3 revalida este diseño contra main tras el rebase). No cambia: loopback `127.0.0.1:7771`, JSON por líneas, 64 KB por línea en loopback, inactividad de 30 s, `state`, `act`, backoff 0,5–8 s.

## Contrato que se conserva
`AgentServer.shared`, `start()`, `port`, `maxLine`, `maxConnections`, `idleTimeout` y `handle(_:)` conservan nombre y firma. `handle(_:)` equivale a loopback y los tests de b462fbf8 no se tocan.

## Opt-in
- Clave `agent.lan` (Bool, `false` por defecto) en UserDefaults; se activa con `-agent.lan YES` (argument domain). Sin segundo mecanismo.
- Todo el código LAN va bajo `#if WAVE_AGENT`. Release de Wave no define el símbolo y debe compilar sin él (strings del binario sin `AgentServer` ni `agent.lan`).
- Con `agent.lan` en `false` el estado LAN es `off` y no se crea listener.

## Channel(kind:)
Pieza parametrizada `Channel(kind: .loopback | .lan)` con su `listener`, su contador de conexiones y su política. `retryDelay`, `retryScheduled`, `listener` y `connections` pasan a ser por canal.
- Loopback: `127.0.0.1:7771`, sin auth, límite `maxConnections` de b462fbf8, backoff/`retry()` como hoy.
- LAN: puerto 0 (lo elige el sistema), anuncia Bonjour `_waveagent._tcp`, auth obligatoria, **4 conexiones** (contadas aparte del loopback). Sin backoff: no reintenta tras `.failed`; solo se intenta de nuevo en `start()`.
- La clasificación sale del **listener que aceptó** la conexión, nunca de la IP remota. Todo lo que entra por el listener LAN exige auth, también desde 127.0.0.1 y ::1.

## ConnectionContext
```swift
struct ConnectionContext { var channel: Kind /* .loopback | .lan */; var authenticated: Bool }
func handle(_ line: Data, context: inout ConnectionContext)
```
- Lo crea quien acepta la conexión (`accept`): loopback con `authenticated = true`, LAN con `false`.
- `receive(_:buffer:)` se llama a sí misma tras cada lectura: el contexto **se pasa y se devuelve por la recursión** (o vive en una clase `ConnectionState` por conexión). No se muta un `var` capturado dentro de `Task {}` (no compila con concurrencia estricta). Solo se toca de forma secuencial: el siguiente `receive` se arma al terminar el `Task`.
- `respond` recibe el canal; no depende de estado global.

## Autenticación LAN
- Primera línea obligatoria: `{"cmd":"auth","token":"<hex64>"}`. Se valida **antes** de procesar nada más del buffer.
- Plazo de 5 s desde `accept`; si vence sin auth, se cancela la conexión.
- Fallo (JSON inválido, otro cmd, token incorrecto o de otra longitud) o línea/buffer > 256 B sin autenticar: `cancel()` **sin responder** y el bucle de `receive` sale enseguida, descartando el resto del buffer.
- El chequeo `tooLong` depende del canal y de `authenticated`: en LAN sin auth es `cancel()` sin `send` (no se envía `line_too_long`, para no revelar el AgentServer). En loopback y en LAN autenticada sigue enviando `{"ok":false,"error":"line_too_long"}`.
- Éxito: responde `{"ok":true}`, cancela el timer de 5 s y las líneas siguientes del mismo buffer se procesan ya autenticadas.
- LAN autenticada usa el mismo `idleTimeout` (30 s) y el mismo límite de línea.
- **Timers** (en `ConnectionState`, uno de cada por conexión):
  - El de 5 s se crea una sola vez en `accept` (LAN), nunca por lectura. Se cancela con el auth correcto y en todas las rutas de cierre (fallo de auth, `tooLong`, error/EOF de `receive`, límite de conexiones, cierre del listener).
  - El idle de 30 s de b462fbf8, que hoy se recrea en cada lectura, en LAN solo se arma después del auth y se re-arma (cancelando el anterior) en cada lectura posterior. Antes del auth rige solo el de 5 s. En loopback no cambia.
  - Cerrar la conexión cancela ambos timers y es idempotente. Ningún timer queda vivo tras cerrar ni duplicado; t3 lo cubre con un test.
- **Tope pre-auth 256 B**: en LAN sin autenticar el límite es 256 B, tanto para el buffer acumulado sin `\n` como para la primera línea; si se supera, es fallo de auth (`cancel()` sin responder). En loopback y tras auth rige el de b462fbf8 (64 KB).
- `cmd token` en LAN responde `forbidden`, aunque esté autenticada.

## Token y Keychain
- 32 bytes de `SecRandomCopyBytes`, hex de 64 caracteres para el cliente.
- Keychain propio de WaveAgent, servicio `agent.token`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (la app corre en segundo plano con audio).
- Se genera **solo** ante `errSecItemNotFound`. Ante cualquier otro error (p. ej. `errSecInteractionNotAllowed`) LAN queda en `failed` con el error en `agent_info`, sin regenerar (evita rotar el token y romper clientes emparejados).
- Lectura una vez, en la cola `app.wave.music.agent.server`, con caché en memoria. El Keychain no se toca desde MainActor.
- Comparación: decodificar el hex a 32 bytes (longitud 64 validada antes; hex inválido = fallo) y comparar bytes en tiempo constante.
- Se obtiene solo con `{"cmd":"token"}` por loopback. No va en el TXT, ni en los logs, ni en `agent_info`.
- Tests: almacén inyectado en memoria, no el Keychain real.

## Bonjour
- Servicio `_waveagent._tcp`. TXT con solo `v=1` (sin token ni nombre de dispositivo).
- Info.plist de WaveAgent (t1): `NSLocalNetworkUsageDescription` y `NSBonjourServices` = `_waveagent._tcp`.

## Estados del listener LAN
`off | setup | ready | waiting | failed`
- `off`: `agent.lan` desactivado. `setup`: arrancando.
- NW `.ready` → `ready`, con `listener.port` (solo existe en `.ready`). `serviceRegistrationUpdateHandler` confirma que Bonjour se anunció.
- NW `.waiting(error)` → `waiting` con el error (permiso de red local denegado o pendiente suele dar DNS PolicyDenied y no pasa a `.failed`). **No es terminal**: si la persona acepta el diálogo, NW pasa a `.ready`.
- NW `.failed` o error de Keychain → `failed` con el error. Sin reintentos.
- Permiso denegado: no se publica Bonjour, el error va al log y a `agent_info`, el loopback sigue funcionando. Sin UI.

## agent_info
Comando nuevo y aditivo: `{"cmd":"agent_info"}`. Responde por loopback y por LAN autenticada:
```json
{"lan":{"enabled":Bool,"state":"off|setup|ready|waiting|failed","error":String?,"port":Int?,"service":"_waveagent._tcp","connections":Int}}
```
Nunca incluye el token. **No tiene relación** con el dict `agent_info` de `generate-project.py`. No cambia `state` ni `act`.
- `respond` es `@MainActor` y estático; el estado LAN lo muta la cola del servidor. `agent_info` toma una instantánea con `queue.sync` (o snapshot inmutable publicado bajo lock); no se lee el estado directamente desde MainActor.

## Fuera de alcance (deferred)
UI que muestra el token y cliente de descubrimiento.

## Checklist en iPhone 15 Pro
1. Release de Wave compila sin `WAVE_AGENT`; strings sin `AgentServer`/`agent.lan`.
2. Sin `-agent.lan YES`: `agent_info` → `enabled:false,state:"off"`; sin servicio Bonjour.
3. Con `-agent.lan YES`: aparece `_waveagent._tcp` con TXT `v=1`; `agent_info` → `ready` y `port`.
4. `cmd token` por loopback devuelve 64 hex; por LAN, `forbidden`.
5. LAN: auth correcta → `{"ok":true}` y comandos funcionan; token malo, JSON inválido, otro cmd o silencio >5 s → conexión cerrada sin respuesta.
6. Línea/buffer > 256 B sin auth (LAN) → cierre sin `line_too_long`; en loopback sí responde `line_too_long`.
7. 5ª conexión LAN rechazada; el loopback no se ve afectado.
8. Conexión desde 127.0.0.1 al puerto LAN también exige auth.
9. Denegar permiso de red local: `waiting`/`failed` con error, loopback sigue, sin reintentos; aceptar el diálogo lleva a `ready`.
10. Reiniciar tras bloqueo: el token no cambia (no regenera ante errores de Keychain).
11. El token no aparece en logs ni en TXT.
12. Tests de b462fbf8 en loopback siguen en verde.
