# debug-mcp Specification

## Purpose

TBD - created by archiving change wave-debug-mcp. Update Purpose after archive.

## Requirements

### Requirement: Sesión aislada
El servidor MCP SHALL arrancar Wave con `userData` y carpeta de música temporales, apuntando a un servidor local, y MUST NOT modificar los datos reales del usuario ni contactar con el servidor de producción. Solo lee datos reales cuando se pide copiar una carpeta o se activa el modo de servicios reales.

#### Scenario: Arranque por defecto
- **WHEN** se llama a `wave_start` sin parámetros
- **THEN** Wave se abre con música de prueba generada y un servidor local
- **AND** la configuración real de Wave no cambia

#### Scenario: Cierre
- **WHEN** se llama a `wave_stop` o termina el servidor MCP
- **THEN** se cierran los procesos hijos y se borran los temporales

### Requirement: Efectos externos neutralizados
La sesión de depuración MUST interceptar diálogos nativos, apertura de enlaces y rutas, papelera y portapapeles, y registrarlos en lugar de ejecutarlos. La única excepción es abrir enlaces de inicio de sesión en el modo de servicios reales.

#### Scenario: Selección de carpeta
- **WHEN** la app abre el diálogo de carpeta
- **THEN** recibe la ruta fijada para la sesión sin mostrar ventana
- **AND** queda registrado en los logs

### Requirement: Interacción con la interfaz
El servidor SHALL permitir capturar la ventana, leer un resumen de elementos visibles, hacer clic, escribir, evaluar JavaScript y esperar una condición con tiempo límite.

#### Scenario: Clic y verificación
- **WHEN** se hace clic en un selector y se espera una condición
- **THEN** responde éxito, o un error que indica el selector o la condición que falló

#### Scenario: App no arrancada
- **WHEN** se llama a una herramienta de interacción sin sesión activa
- **THEN** responde un error que indica usar `wave_start`

### Requirement: Diagnóstico
El servidor SHALL ofrecer los logs de consola, errores del proceso principal, llamadas IPC, red y backend, filtrables por fuente y nivel y con un límite de líneas.

#### Scenario: Fallo en un handler IPC
- **WHEN** un handler `wave:*` lanza un error
- **THEN** `wave_logs` muestra canal, duración y mensaje del error

#### Scenario: Secretos
- **WHEN** una entrada contiene un token o cabecera de autorización
- **THEN** el valor se devuelve oculto

### Requirement: Backend local
El servidor SHALL poder arrancar el backend Flask con `WAVE_BASE_DIR` temporal en un puerto libre y conectar la app a él.

#### Scenario: Sesión con backend real
- **WHEN** se llama a `wave_start` con `backend: "flask"`
- **THEN** la app lista la música de prueba servida por Flask

### Requirement: Proceso principal
El servidor SHALL permitir evaluar JavaScript en el proceso principal de la sesión, con acceso a los módulos de Electron.

#### Scenario: Activar un menú
- **WHEN** se evalúa en el proceso principal el clic de un elemento del menú de la aplicación
- **THEN** la app reacciona como si lo pulsara el usuario

### Requirement: Llamadas directas al backend
Con el backend Flask activo, el servidor SHALL permitir llamar a cualquier endpoint con la autenticación de la sesión e informar de la URL local de su web.

#### Scenario: Consulta de un endpoint
- **WHEN** se llama a `wave_api` con método y ruta
- **THEN** devuelve estado HTTP y cuerpo acotado, sin exponer el token

#### Scenario: Sin backend Flask
- **WHEN** se llama a `wave_api` en una sesión con servidor falso
- **THEN** responde un error que indica arrancar con `backend: "flask"`

### Requirement: Datos propios
`wave_start` SHALL aceptar una carpeta de música del usuario y trabajar sobre una copia temporal, y SHALL aceptar la ruta del motor de análisis armónico.

#### Scenario: Reproducir un bug con música propia
- **WHEN** se arranca con `musicDir` y se mueven o borran archivos en la app
- **THEN** la carpeta original queda intacta

#### Scenario: Carpeta demasiado grande
- **WHEN** la carpeta supera el límite de copia
- **THEN** `wave_start` falla indicando tamaño y límite

### Requirement: Modo de servicios reales
El acceso a Beatport y Spotify reales MUST estar desactivado por defecto y solo activarse con la variable de entorno `WAVE_MCP_REAL_SERVICES=1` en la configuración del servidor MCP; ninguna herramienta puede activarlo.

#### Scenario: Desactivado
- **WHEN** la variable no está definida
- **THEN** la sesión no usa credenciales ni cuentas del usuario

#### Scenario: Activado
- **WHEN** la variable está definida
- **THEN** `wave_start` indica que la sesión actúa sobre cuentas reales
- **AND** el servidor de Wave sigue siendo local
