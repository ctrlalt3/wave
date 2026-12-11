# Tareas — 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] desktop/mcp/server.cjs tools/list tools/call
- [ ] interact.cjs isError content
- [ ] AgentServer port listen
- [ ] NWListener NWConnection WaveAgent
- [ ] AgentServer op: lista de operaciones
- [ ] iproxy
- [ ] WAVE_IOS_PORT
- [ ] Requirement: Interacción con la interfaz debug-mcp

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Cliente iOS por iproxy (ios.cjs) · desktop/mcp/ios.cjs · verify: node -e "require('./desktop/mcp/ios.cjs')" carga sin errores. Sin iproxy, state() rechaza en 5 s o menos con un mensaje que nombra iproxy y WaveAgent. Una op fuera de la lista se rechaza sin abrir el socket.
- [ ] t2 Registrar ios_state e ios_act en server.cjs (dep: t1) · desktop/mcp/server.cjs · verify: tools/list incluye ios_state e ios_act. Sin dispositivo, ambas devuelven isError con el mensaje sobre iproxy y WaveAgent, y el proceso sigue vivo.
- [ ] t3 Delta de spec debug-mcp (iOS) · openspec/changes/725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr/specs/debug-mcp/spec.md · verify: openspec validate 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr pasa
- [ ] t4 Verificación final (dep: t1, t2, t3) · verify: Las dos tools responden con el dispositivo conectado. Sin iproxy, error legible en 5 s o menos. openspec validate en verde.

## 5. Revisión
- [ ] Revisar los cambios
