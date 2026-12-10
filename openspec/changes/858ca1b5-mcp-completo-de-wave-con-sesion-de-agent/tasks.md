# Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] function trusted(event)
- [ ] function send(channel
- [ ] setSource(
- [ ] wave:source-changed
- [ ] win.webContents
- [ ] Menu.buildFromTemplate
- [ ] localStorage
- [ ] contents.focus()
- [ ] sendInputEvent
- [ ] capturePage
- [ ] BrowserWindow.getAllWindows()[0]
- [ ] clipboard.writeBuffer
- [ ] protocol.handle('wave-audio'
- [ ] exposeInMainWorld('wave'
- [ ] dialog.showOpenDialog(win
- [ ] history.pushState

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Traer el desktop actual y el MCP a la rama · desktop/ · verify: En el worktree existen desktop/mcp/server.cjs e interact.cjs, y `cd desktop && npm test` pasa
- [ ] t2 main.cjs: estado por ventana y ventana de agente (dep: t1) · desktop/main.cjs + desktop/preload.cjs · verify: npm test pasa; abrir la ventana del agente con la app abierta no cambia getFocusedWindow ni la vista de la persona
- [ ] t3 Puente local opcional (dep: t2) · desktop/agent-bridge.cjs + desktop/package.json · verify: Con el puente activo, `nc -U <socket>` responde a snapshot; sin activarlo no existe el socket
- [ ] t4 interact.cjs sin robar el foco (dep: t1) · desktop/mcp/interact.cjs + desktop/mcp/harness.cjs · verify: wave-debug: wave_start, wave_type con enter=true y wave_snapshot funcionan; npm test pasa
- [ ] t5 Servidor MCP 'wave' con inventario completo (dep: t3, t4) · desktop/mcp/agent-server.cjs · verify: Listar herramientas desde Claude Code muestra todas con su esquema; wave_navigate cambia solo la ventana del agente
- [ ] t6 UI en modo agente (dep: t2) · desktop/ui/app.js + desktop/ui/navigation.js · verify: Navegar en la ventana del agente no cambia la vista ni el localStorage de la ventana de la persona
- [ ] t7 Test de independencia y documentación (dep: t5, t6) · desktop/test/agent-session.cjs + desktop/README.md + openspec/specs/debug-mcp/spec.md · verify: `npx electron test/agent-session.cjs` sale con 0; npm test pasa
- [ ] t8 Verificación final (dep: t2, t3, t4, t5, t6, t7) · verify: Todos los comandos pasan y la ventana de la persona no cambia de ruta, foco ni scroll durante la sesión del agente

## 5. Revisión
- [ ] Revisar los cambios
