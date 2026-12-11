# Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] function trusted(event)
- [ ] function handle(name,fn)
- [ ] function send(channel
- [ ] function setSource(
- [ ] wave:source-changed
- [ ] attachSyncWindow
- [ ] Menu.buildFromTemplate
- [ ] protocol.handle('wave-audio'
- [ ] dialog.showOpenDialog(win
- [ ] clipboard.write
- [ ] shell.openExternal
- [ ] contents.focus()
- [ ] BrowserWindow.getAllWindows()[0]
- [ ] exposeInMainWorld('wave'
- [ ] history.pushState
- [ ] localStorage

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [ ] t1 Base: instantánea del desktop sin commitear · desktop/ + openspec/specs/debug-mcp/ · verify: Existen desktop/main.cjs, desktop/mcp/server.cjs, desktop/mcp/interact.cjs y desktop/mcp/harness.cjs; el commit de t1 existe; el resultado de `cd desktop && npm test` está anotado en handoff.md
- [ ] t2 main.cjs por ventana y ventana del agente (dep: t1) · desktop/main.cjs + desktop/preload.cjs · verify: `cd desktop && npm test` pasa; con harness, crear la ventana del agente no cambia BrowserWindow.getFocusedWindow() ni la vista de la persona, y setSource desde el agente no emite source-changed a la persona
- [ ] t3 Puente local opcional por socket Unix (dep: t2) · desktop/agent-bridge.cjs + desktop/main.cjs · verify: Con harness y WAVE_AGENT_BRIDGE=1, `nc -U <userData>/agent.sock` responde a {"op":"snapshot"}; `stat` muestra 0600; sin la variable no existe el socket ni hay puerto TCP abierto (lsof)
- [ ] t4 interact.cjs y harness sin robar el foco (dep: t1) · desktop/mcp/interact.cjs + desktop/mcp/harness.cjs + desktop/test/mcp.test.cjs · verify: `cd desktop && npm test` pasa; desde wave-debug (harness): wave_start, wave_type con enter=true y wave_snapshot funcionan sin cambiar getFocusedWindow()
- [ ] t5 Servidor MCP 'wave' con inventario completo (dep: t3, t4) · desktop/mcp/agent-server.cjs + desktop/package.json · verify: Listar herramientas (tools/list por stdio) devuelve todas con inputSchema; con harness, wave_navigate cambia solo la vista del agente y wave_person_state no la altera
- [ ] t6 UI en modo agente (mínimo) (dep: t2) · desktop/ui/app.js + desktop/ui/navigation.js · verify: Con harness: navegar en la ventana del agente no cambia la vista, el scroll ni el localStorage de la persona; la caché de ui-state refleja la ruta de la persona
- [ ] t7 Test de independencia y documentación (dep: t5, t6) · desktop/test/agent-session.cjs + desktop/README.md + openspec/specs/debug-mcp/spec.md · verify: `cd desktop && npx electron test/agent-session.cjs` sale con 0; `npm test` pasa
- [ ] t8 Verificación final (dep: t1, t2, t3, t4, t5, t6, t7) · verify: Todos los comandos salen con 0 y la ruta, el foco y el scroll de la persona no cambian durante la sesión del agente

## 5. Revisión
- [ ] Revisar los cambios
