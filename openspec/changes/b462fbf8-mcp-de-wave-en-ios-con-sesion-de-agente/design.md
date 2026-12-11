# Diseño — WaveAgent (iOS)

Cambio: b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente · tarea t1

## Alcance

Solo la parte iOS. Un target nuevo, `WaveAgent`, que compila el mismo código de Wave con los flags `WAVE_APP` y `WAVE_AGENT`, más un servidor de control por loopback. La app Wave de la persona no cambia. La parte de `wave-debug` (`ios.cjs` y las herramientas `ios_*`) queda diferida (t4) hasta que 858ca1b5 esté fusionado.

## Decisiones

1. **Target y identidad.** Target `WaveAgent` en `ios/project.yml`, bundle id `app.wave.music.ios.agent`, App Group `group.app.wave.music.agent`. Sin widgets y sin esquema de URL `wave://`. El Xcode project se genera con `ios/scripts/generate-project.py`, no con xcodegen.
2. **Código propio.** Vive en `ios/WaveAgent/` (`AgentServer.swift`, `Info.plist`, `WaveAgent.entitlements`). Wave nunca lo compila.
3. **Flag.** `WAVE_AGENT` solo existe en el target `WaveAgent`. Wave Debug y Release no lo definen, así que no incluyen el servidor. `WaveWidgetState.group` pasa a depender de `WAVE_AGENT`.
4. **Acceso.** `NWListener` solo en `127.0.0.1:7771`, sin descubrimiento en red ni autenticación. Se accede por USB con `iproxy`.
5. **Audio.** `AVAudioSession` con `.mixWithOthers` para no cortar lo que la persona tenga sonando en otra app.
6. **Biblioteca de Música bloqueada en el agente.** La app Música no mezcla audio, así que `WavePlayer` no reproduce desde `MPMusicPlayerController.applicationQueuePlayer` en WaveAgent. Esto lo implementa t7.
7. **Sección observable.** Hoy `section` es `@State private var section` dentro de `WaveApp` (`ios/Wave/WaveApp.swift:41`). Para que el servidor la lea y la cambie, se añade `AgentNavigation` (`section` como `@Published`), creado solo bajo `WAVE_AGENT`. El servidor no depende de la jerarquía SwiftUI.
8. **Sin trabajo de widgets.** Bajo `WAVE_AGENT`, `publishWidgetSnapshot` (`ios/Wave/WidgetPlayback.swift:74`) y `publishWidgetCatalog` (`ios/Wave/WaveApp.swift:106`) salen al principio con `#if WAVE_AGENT return #endif`. Así no se codifica, no se escribe en el App Group y no se llama a `WidgetCenter`. El comportamiento de Wave no cambia.

## Protocolo

Una conexión TCP en `127.0.0.1:7771`. Cada petición es un objeto JSON en una sola línea terminada en `\n`. Cada respuesta es un objeto JSON en una línea.

### Límites

- Línea máxima de 64 KB. Si se supera sin `\n`, se responde error y se cierra la conexión.
- JSON inválido: se responde `{"ok":false,"error":"invalid_json"}` y la conexión sigue abierta.
- Máximo 2–4 conexiones simultáneas. Las que sobran se cierran al aceptarse.
- Cierre por inactividad (p. ej. 30 s sin datos).
- Decodificación y ejecución fuera del hilo principal, en una cola propia. Solo se salta a `@MainActor` para leer o actuar sobre `WavePlayer` y `AgentNavigation`.
- Una línea puede traer varios comandos separados por `\n`. Se procesan en orden.

### `state`

Devuelve pantalla, reproductor y cola. La cola nunca se serializa entera: puede tener miles de canciones.

Petición:
```json
{"cmd":"state"}
```

Respuesta:
```json
{"ok":true,"screen":"server","player":{"isPlaying":true,"title":"Tema","artist":"Artista","position":42.5,"duration":210.0,"shuffle":false,"repeat":false,"error":null},"queue":{"index":3,"total":120,"window":[{"index":0,"id":"…","title":"…"}]}}
```

- `queue.window` tiene la canción actual y ±10 alrededor (máx. 21 entradas).
- `queueLimit` es opcional, con tope de 50. Si se pide más, se recorta a 50.

Petición con `queueLimit`:
```json
{"cmd":"state","queueLimit":5}
```

### `act`

Llama a métodos que ya existen. No añade lógica nueva de reproducción.

| `op` | Efecto | Llamada existente |
|---|---|---|
| `resume` / `pause` / `toggle` | Reproducir, pausar o alternar | `WavePlayer.shared` |
| `next` / `previous` | Canción siguiente o anterior | `WavePlayer.shared` |
| `seek` | Saltar a `at` segundos | `WavePlayer.shared` |
| `shuffle` / `repeat` | Alternar modo | `WavePlayer.shared` |
| `select` | Cambiar de sección (`value`: `server`, `library`…) | `AgentNavigation.section` |
| `play` | Reproducir canción de la nube (`id`) | `chooseWidgetSong(source: .cloud, id:, serverID:)` |
| `server` | Fijar servidor (`url`) | escribe `wave.server` en los UserDefaults del agente |

Ejemplos:
```json
{"cmd":"act","op":"server","url":"https://wave.example.com"}
{"cmd":"act","op":"play","id":"12345"}
{"cmd":"act","op":"toggle"}
{"cmd":"act","op":"seek","at":30}
{"cmd":"act","op":"select","value":"library"}
```

Respuesta de éxito: `{"ok":true}`. Respuesta de error: `{"ok":false,"error":"…"}`.

`play` calcula `serverID` con `WaveWidgetBrowserStorage.key(api.base.absoluteString)`. Si no hay servidor configurado, responde error.

### Arranque del agente

El sandbox del agente está vacío: `WavePlaybackStorage.root`, los UserDefaults (`wave.server` en `WaveHome`) y `LocalLibrary` no tienen datos. Por eso `act server` y `act play` son el camino para arrancar. Sin ellos, `performWidgetCommand` cae en `restoreWidgetQueue`, que solo deja `error = 'Abre Wave…'` y el agente no puede oír nada.

## Ciclo de vida y límites de iOS

- Solo hay una app en primer plano. Mientras la persona usa otra app, WaveAgent no responde salvo que esté en primer plano o con audio sonando.
- Al pasar a segundo plano sin audio, iOS suspende el proceso y el `NWListener` queda en `.failed` o `.cancelled`.
- Reinicio: el servidor se recrea en `stateUpdateHandler` solo con backoff (p. ej. 0,5 s, 1 s, 2 s… tope 8 s) y al volver a `.active`. No hay temporizadores de sondeo.
- El audio con `.mixWithOthers` no mantiene viva la app por sí solo si no suena nada.
- Límite aceptado y documentado: la independencia es de datos y de interfaz, no de primer plano. La persona sigue usando su app Wave o cualquier otra sin que el agente se entere de su interfaz.

## Checklist de medición (iPhone 15 Pro)

La mide la persona al fusionar. No bloquea t2–t5.

- [ ] Instalar `Wave` y `WaveAgent` en el iPhone 15 Pro. Ambas abren sin errores.
- [ ] Con `iproxy 7771 7771` activo, `echo '{"cmd":"state"}' | nc 127.0.0.1 7771` devuelve JSON con `ok`.
- [ ] `act server` con la URL del servidor y luego `act play` con un id válido: después, `state` da `player.isPlaying=true`.
- [ ] `act toggle`, `act next`, `act seek`, `act select` responden `{"ok":true}` y `state` refleja el cambio.
- [ ] Línea de más de 64 KB sin `\n`: el servidor responde error y cierra la conexión.
- [ ] Una línea con JSON inválido responde `invalid_json` y la conexión sigue.
- [ ] Dos comandos en un mismo paquete responden en orden.
- [ ] Con música sonando en Música o Spotify, al abrir WaveAgent el audio ajeno no se corta (`.mixWithOthers`).
- [ ] La app Wave de la persona no cambia: sin el flag no aparece `AgentServer` en el binario Release (`nm` o `strings`), y su reproducción y widgets se comportan igual.
- [ ] Tras pasar WaveAgent a segundo plano sin audio y volver a primer plano, el listener se recrea y `state` responde.
- [ ] Sin `iproxy` no hay escucha accesible desde la red local (comprobar desde otro dispositivo que no conecta).

## Pendiente

- t4: `ios.cjs` y herramientas `ios_*` en wave-debug, diferido hasta fusionar 858ca1b5.
- La medición de la checklist la hace la persona en el iPhone 15 Pro al fusionar.
