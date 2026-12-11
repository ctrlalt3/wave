# Herramientas ios_* en el MCP wave-debug (tras 858ca1b5)

Tipo: Función · severidad 20 · ocurrencias 1

## Descripción
Cuando 858ca1b5 esté fusionado: añadir desktop/mcp/ios.cjs y registrar ios_state/ios_act en server.cjs. Hablan con el AgentServer de WaveAgent por iproxy (127.0.0.1, JSON por líneas). Actualizar la spec debug-mcp. Depende de b462fbf8 (target WaveAgent y AgentServer).
