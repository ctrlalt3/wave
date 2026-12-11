# Tareas — 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] desktop/mcp/server.cjs registro de tools (tools/list, tools/call)
- [ ] interact.cjs exports y forma del handler
- [ ] AgentServer puerto escucha WaveAgent
- [ ] NWListener|GCDAsyncSocket|Network.framework en WaveAgent
- [ ] iproxy en scripts o README
- [ ] openspec/specs/debug-mcp/spec.md Requirement: Interacción con la interfaz
- [ ] ios_state|ios_act
- [ ] WAVE_IOS_PORT|IPROXY

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Cliente iOS por iproxy (ios.cjs) · desktop/mcp/ios.cjs · verify: node -e "require('./desktop/mcp/ios.cjs')" carga sin errores; con iproxy activo, state() devuelve JSON; sin iproxy, error legible en menos de 5 s
- [ ] t2 Registrar ios_state e ios_act en server.cjs (dep: t1) · desktop/mcp/server.cjs · verify: tools/list del MCP wave-debug incluye ios_state e ios_act; llamarlas sin dispositivo devuelve isError con mensaje, no excepción
- [ ] t3 Delta de spec debug-mcp · openspec/changes/725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr/specs/debug-mcp/spec.md · verify: openspec validate 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr pasa
- [ ] t4 Verificación final (dep: t1, t2, t3) · verify: Con un iPhone, iproxy y WaveAgent en marcha, ios_state devuelve el estado e ios_act ejecuta una acción; openspec validate en verde

## 5. Revisión
- [ ] Revisar los cambios
