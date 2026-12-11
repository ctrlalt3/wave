# Tareas — 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] static let port: NWEndpoint.Port
- [ ] case "act"
- [ ] mcp.registerTool('wave_api'
- [ ] for (const module of [interact,logs,backend])
- [ ] ### Requirement: Interacción con la interfaz
- [ ] WAVE_IOS_PORT
- [ ] iproxy

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] t1 Cliente iOS y tools ios_state/ios_act (ios.cjs) + tests · desktop/mcp/ios.cjs + desktop/test/mcp-ios.test.cjs · verify: cd desktop && node --test test/mcp-ios.test.cjs en verde; node -e "require('./mcp/ios.cjs')" carga
- [x] t2 Registrar ios.cjs en server.cjs (dep: t1) · desktop/mcp/server.cjs · verify: cd desktop && npm test en verde. Con un Client MCP por stdio, tools/list incluye ios_state e ios_act. Sin iproxy, ios_state devuelve isError con el mensaje sobre iproxy/WaveAgent y el proceso sigue vivo.
- [ ] t3 Delta de spec debug-mcp (iOS) y nota en CLAUDE.md · openspec/changes/725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr/specs/debug-mcp/spec.md + CLAUDE.md · verify: openspec validate 725ee08c-herramientas-ios-en-el-mcp-wave-debug-tr pasa
- [ ] t4 Verificación final (dep: t1, t2, t3) · verify: npm test en verde; openspec validate en verde; error legible sin iproxy en ≤5 s

## 5. Revisión
- [x] Revisar los cambios
- [x] r2 Tests: op fuera de lista y server no local sin socket, ios_state por stdio sin wave_start, timeout de play · desktop/test/mcp-ios.test.cjs
- [x] r3 Delta: MODIFIED de Sesión aislada e Interacción con la interfaz (acota aislamiento y App no arrancada a escritorio) · specs/debug-mcp/spec.md
- [ ] r4 Revisión: t3/t4 sin cerrar · bloqueado: desktop/node_modules sin zod ni @modelcontextprotocol/sdk (npm install pendiente), así que npm test, tools/list por stdio y openspec validate no se pudieron ejecutar
- [x] r5 Revisión: ios_act server valida URL (solo http(s) local) antes del socket + test · desktop/mcp/ios.cjs
- [x] r6 Revisión: test por stdio de tools/list con ios_state e ios_act (ios_state sin wave_start, op desconocida y URL no local ya cubiertos) · desktop/test/mcp-ios.test.cjs
- [x] r7 Revisión: require('zod') al principio del módulo · desktop/mcp/ios.cjs
- [x] r8 Revisión: el delta ya modifica Sesión aislada e Interacción (App no arrancada acotada a escritorio); verificado contra la spec base · specs/debug-mcp/spec.md
- [ ] r9 Revisión: t3/t4 sin cerrar · bloqueado: `npm ci --prefix desktop` requiere aprobación de la persona y no se pudo ejecutar (desktop/node_modules no existe). Falta: instalar, `npm test` en verde (o demostrar en main que library.test.cjs falla igual por la carátula FLAC), tools/list por stdio y `openspec validate`
