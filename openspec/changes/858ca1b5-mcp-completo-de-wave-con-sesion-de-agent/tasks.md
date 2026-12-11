# Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] function handle(name,fn)
- [ ] function trusted(event)
- [ ] function send(channel
- [ ] function serialize(
- [ ] scanController?.abort()
- [ ] function setSource(
- [ ] wave:source-changed
- [ ] attachSyncWindow
- [ ] backgroundThrottling
- [ ] Menu.buildFromTemplate
- [ ] protocol.handle('wave-audio'
- [ ] dialog.show
- [ ] clipboard.write
- [ ] shell.openExternal
- [ ] contents.focus()
- [ ] BrowserWindow.getAllWindows()[0]
- [ ] exposeInMainWorld('wave'
- [ ] wave:refresh
- [ ] setInterval(renderSyncStatus
- [ ] history.pushState
- [ ] localStorage

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Base: instantánea del desktop sin commitear · desktop/ + openspec/specs/debug-mcp/ · verify: Existen desktop/main.cjs, desktop/mcp/{server,interact,harness}.cjs y el commit de t1; el resultado de npm test está anotado en handoff.md
- [ ] t2 main.cjs: AGENT_CHANNELS en handle() y send separado (dep: t1) · desktop/main.cjs · verify: `cd desktop && npm test` pasa; la tabla de canales está en handoff.md; grep muestra que ningún canal con dialog/shell/clipboard/win/scan() está en AGENT_CHANNELS
- [ ] t3 Sesión y ventana del agente (perezosa) (dep: t2) · desktop/main.cjs · verify: Con harness: crear la ventana del agente no cambia BrowserWindow.getFocusedWindow() ni la ruta de la persona; sin WAVE_AGENT_BRIDGE la ventana no existe
- [ ] t4 Puente local por socket Unix 0600 (dep: t3) · desktop/agent-bridge.cjs + desktop/main.cjs · verify: Con harness y WAVE_AGENT_BRIDGE=1, `nc -U <userData>/agent.sock` responde a {"op":"snapshot"} y `stat` da 0600; sin la variable no hay socket y lsof no muestra puertos TCP
- [ ] t5 interact.cjs y harness sin robar el foco (dep: t1) · desktop/mcp/interact.cjs + desktop/mcp/harness.cjs + desktop/test/mcp.test.cjs · verify: `cd desktop && npm test` pasa; desde wave-debug con harness, wave_start + wave_type(enter=true) + wave_snapshot funcionan sin cambiar getFocusedWindow()
- [ ] t6 Servidor MCP 'wave' con inventario completo (dep: t4, t5) · desktop/mcp/agent-server.cjs + desktop/package.json · verify: tools/list por stdio devuelve todas las herramientas con inputSchema; con harness, wave_navigate cambia solo la vista del agente y wave_person_state no altera la de la persona
- [ ] t7 UI en modo agente (mínimo) y estado de la persona (dep: t3) · desktop/ui/app.js + desktop/ui/navigation.js + desktop/preload.cjs · verify: Con harness: navegar en el agente no cambia la ruta, el scroll ni el localStorage de la persona; person-state refleja la ruta de la persona
- [ ] t8 Test de independencia y documentación (dep: t6, t7) · desktop/test/agent-session.cjs + desktop/README.md + openspec/specs/debug-mcp/spec.md · verify: `cd desktop && npx electron test/agent-session.cjs` sale con 0 y `npm test` pasa
- [ ] t9 Verificación final (dep: t1, t2, t3, t4, t5, t6, t7, t8) · verify: Todos los comandos salen con 0 y la ruta, el foco y el scroll de la persona no cambian durante la sesión del agente

## 5. Revisión
- [ ] Revisar los cambios
