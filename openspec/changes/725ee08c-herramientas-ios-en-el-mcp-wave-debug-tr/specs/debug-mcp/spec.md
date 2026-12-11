## MODIFIED Requirements

### Requirement: Sesión aislada
El servidor MCP SHALL arrancar Wave con `userData` y carpeta de música temporales, apuntando a un servidor local, y MUST NOT modificar los datos reales del usuario ni contactar con el servidor de producción. Solo lee datos reales cuando se pide copiar una carpeta o se activa el modo de servicios reales. Este aislamiento aplica a la sesión de escritorio iniciada con `wave_start`; las herramientas `ios_state` e `ios_act` quedan fuera de él porque actúan sobre la app iOS real.

#### Scenario: Arranque por defecto
- **WHEN** se llama a `wave_start` sin parámetros
- **THEN** Wave se abre con música de prueba generada y un servidor local
- **AND** la configuración real de Wave no cambia

#### Scenario: Cierre
- **WHEN** se llama a `wave_stop` o termina el servidor MCP
- **THEN** se cierran los procesos hijos y se borran los temporales

### Requirement: Interacción con la interfaz
El servidor SHALL permitir capturar la ventana, leer un resumen de elementos visibles, hacer clic, escribir, evaluar JavaScript y esperar una condición con tiempo límite. Las herramientas `ios_state` e `ios_act` no forman parte de esta interacción de escritorio y no requieren sesión.

#### Scenario: Clic y verificación
- **WHEN** se hace clic en un selector y se espera una condición
- **THEN** responde éxito, o un error que indica el selector o la condición que falló

#### Scenario: App no arrancada
- **WHEN** se llama a una herramienta de interacción de escritorio sin sesión activa
- **THEN** responde un error que indica usar `wave_start`

## ADDED Requirements

### Requirement: Control de la app iOS
El servidor SHALL ofrecer `ios_state` e `ios_act` para leer el estado y ejecutar operaciones en la app iOS real a través de AgentServer de WaveAgent, en `127.0.0.1` por el puerto de `WAVE_IOS_PORT` o, si no está definido, el 7771 de AgentServer. Cada petición MUST ser un JSON por línea. `ios_act` MUST aceptar solo las operaciones que define AgentServer y MUST rechazar cualquier otra sin abrir la conexión. Estas herramientas MUST NOT depender de `wave_start`: actúan sobre el dispositivo y quedan fuera del aislamiento de la sesión de escritorio. Si `ios_act` recibe `server` con una URL que no sea `http` o `https` apuntando a `localhost` o `127.0.0.1`, MUST rechazarla. Las operaciones `play` y las demás que usan la cuenta y el servidor reales de la app se ejecutan sin aislamiento.

#### Scenario: Estado con dispositivo
- **WHEN** se llama a `ios_state` con iproxy y WaveAgent activos
- **THEN** responde la pantalla, el reproductor y la cola solicitada, con como máximo 50 elementos
- **AND** no requiere `wave_start`

#### Scenario: Operación desconocida rechazada
- **WHEN** se llama a `ios_act` con una operación que AgentServer no define
- **THEN** responde un error que indica la operación no admitida
- **AND** no se abre ninguna conexión

#### Scenario: Sin iproxy o sin WaveAgent
- **WHEN** se llama a `ios_state` o `ios_act` y la conexión es rechazada, se agota el tiempo o se cierra sin respuesta
- **THEN** responde un error en 5 segundos o menos que nombra iproxy y WaveAgent
- **AND** el servidor MCP sigue activo

#### Scenario: URL de servidor no local
- **WHEN** se llama a `ios_act` con `server` y una URL que no es http(s) local
- **THEN** responde un error que indica que solo se admiten URLs locales
