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
