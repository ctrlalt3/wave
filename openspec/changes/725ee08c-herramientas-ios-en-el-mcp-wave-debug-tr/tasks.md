# Tareas — 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] desktop/mcp/server.cjs tools/list tools/call registro
- [ ] interact.cjs module.exports isError content
- [ ] AgentServer port listen
- [ ] NWListener|Network.framework|NWConnection en WaveAgent
- [ ] ops|op: en AgentServer (lista de operaciones)
- [ ] iproxy en scripts/README
- [ ] Requirement: Interacción con la interfaz en openspec/specs/debug-mcp/spec.md
- [ ] WAVE_IOS_PORT|IPROXY

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Cliente iOS por iproxy (ios.cjs) · desktop/mcp/ios.cjs · verify: node -e "require('./desktop/mcp/ios.cjs')" carga sin errores. Sin iproxy, state() rechaza en menos de 5 s con un mensaje que menciona iproxy y WaveAgent. Una op que no está en la lista se rechaza sin abrir el socket.
- [ ] t2 Registrar ios_state e ios_act en server.cjs (dep: t1) · desktop/mcp/server.cjs · verify: tools/list del MCP wave-debug incluye ios_state e ios_act. Llamarlas sin dispositivo devuelve isError con el mensaje sobre iproxy y WaveAgent, y el proceso sigue vivo.
- [ ] t3 Delta de spec debug-mcp (inspección e interacción iOS) · openspec/changes/725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr/specs/debug-mcp/spec.md · verify: openspec validate 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr pasa
- [ ] t4 Verificación final (dep: t1, t2, t3) · verify: Las dos tools responden con el dispositivo. Sin iproxy, error legible en 5 s o menos. openspec validate en verde.

## 5. Revisión
- [ ] Revisar los cambios
