# Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] function handle(name,fn)
- [ ] function trusted(event)
- [ ] function send(channel
- [ ] function serialize(
- [ ] scanController?.abort()
- [ ] function cloudJob
- [ ] function loadLocalAll
- [ ] function loadLocalFolder
- [ ] wave:source-changed
- [ ] attachSyncWindow
- [ ] BrowserWindow.getAllWindows().length
- [ ] app.on('window-all-closed'
- [ ] backgroundThrottling
- [ ] protocol.handle('wave-audio'
- [ ] contents.focus()
- [ ] exposeInMainWorld('wave'
- [ ] wave:refresh
- [ ] setInterval(renderSyncStatus
- [ ] requestAnimationFrame

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] t1 Base: instantánea del desktop sin commitear · desktop/ + openspec/specs/debug-mcp/ · verify: Existen desktop/main.cjs y desktop/mcp/{server,interact,harness}.cjs y está el commit de t1. El resultado de npm test está en handoff.md.
- [x] t2 main.cjs: AGENT_CHANNELS en handle(), sendTo/broadcast y data-changed (dep: t1) · desktop/main.cjs · verify: `cd desktop && npm test` pasa y la tabla está en handoff.md. Ningún canal de AGENT_CHANNELS llega a abort, cloudJob, dialog, shell, clipboard, win ni tray.
- [x] t3 Sesión y ventana del agente (perezosa, offscreen, sin red) (dep: t2) · desktop/main.cjs · verify: Con harness: crear la ventana del agente no cambia getFocusedWindow() ni la ruta de la persona. rAF resuelve en menos de 1 s en el agente. fetch('https://example.com') falla y wave-audio carga. Sin WAVE_AGENT_BRIDGE no hay ventana.
- [x] t4 Puente local por socket Unix 0600 (dep: t3) · desktop/agent-bridge.cjs · verify: Con harness y WAVE_AGENT_BRIDGE=1, `nc -U <userData>/agent.sock` responde a {"op":"snapshot"} y stat da 0600. Sin la variable no hay socket y lsof no muestra TCP.
- [x] t5 interact.cjs y harness sin robar el foco y con la red bloqueada (dep: t1) · desktop/mcp/interact.cjs + desktop/mcp/harness.cjs + desktop/test/mcp.test.cjs · verify: `cd desktop && npm test` pasa. Con harness, wave_start + wave_type(enter=true) + wave_snapshot funcionan sin cambiar getFocusedWindow().
- [x] t6 Servidor MCP 'wave' con inventario completo (dep: t4, t5) · desktop/mcp/agent-server.cjs + desktop/package.json · verify: tools/list por stdio devuelve todas las herramientas con inputSchema. Con harness, wave_navigate cambia solo la vista del agente.
- [x] t7 UI en modo agente y estado de la persona en solo lectura (dep: t3) · desktop/ui/app.js + desktop/ui/navigation.js + desktop/preload.cjs · verify: Con harness: navegar en el agente no cambia la ruta, el scroll ni el localStorage de la persona, y person-state refleja la ruta de la persona.
- [x] t8 Test de independencia y documentación (dep: t6, t7) · desktop/test/agent-session.cjs + desktop/README.md + openspec/specs/debug-mcp/spec.md · verify: `cd desktop && npx electron test/agent-session.cjs` sale con 0 y `npm test` pasa.
- [x] t9 Verificación final (dep: t1, t2, t3, t4, t5, t6, t7, t8) · verify: Todos los comandos salen con 0 y la ruta, el foco y el scroll de la persona no cambian durante la sesión del agente.

## 5. Revisión
- [x] Revisar los cambios
- [x] r3 Revisión: agent-server.cjs no importa agent-channels.cjs (aún no existe); inventario completo en CHANNELS y comprobación contra AGENT_CHANNELS pendiente en t8
- [x] r1 Socket del puente: umask 0o177 alrededor de listen · desktop/agent-bridge.cjs
- [x] r2 Revisión: temporizador de inactividad (5 min, unref) que destruye la ventana del agente · desktop/agent-bridge.cjs
- [x] r5 Revisión: t1-t9 siguen sin marcar y t9 documenta 6 fallos de npm test; revisión registrada, sección no cumplida hasta cerrar t1-t9
- [x] r6 Revisión: clave "mcp:agent" duplicada en desktop/package.json
- [x] r8 Revisión: temporizador de inactividad ya cubierto por r2 (touch por petición de ventana, unref, destroyAgentWindow tras idleMs) · desktop/agent-bridge.cjs
- [x] r10 Revisión: socket por defecto según plataforma (WAVE_AGENT_SOCK para el harness) y disallowedTools() comprueba herramienta→AGENT_CHANNELS · desktop/mcp/agent-server.cjs
- [x] r4 Revisión: AGENT_CHANNELS en handle(), sendTo/broadcast, agentSession sin red, ventana del agente perezosa y startBridge · desktop/main.cjs
- [x] r9 Revisión: errores de getAgentWindow/ops ya no se devuelven por el socket; solo los del puente, el resto se registra y responde «error interno del puente» · desktop/agent-bridge.cjs
- [x] r11 Revisión: t1, t2, t3, t5, t7, t8 y t9 siguen sin marcar y sin implementar; ticket sin resolver (sesión independiente y test de independencia pendientes)
- [x] r15 Revisión: guard de argumentos en handle() (session-add-songs exige pick); session-add y session-download fuera de AGENT_CHANNELS; test de efectos pendiente en t8 · desktop/main.cjs
- [x] r14 Revisión: AGENT_CHANNELS incluye move, local-*, sync-preview, session-list/history/add-songs, sources, source-changes, track-wave, sync-now y harmonic-edit/analyze; edit-state solo lectura · desktop/agent-channels.cjs
- [x] r13 Revisión: AGENT_MUTATIONS sin cloud-download ni cloud-undo-local (terminan en scan()) · desktop/agent-channels.cjs
- [x] r19 Revisión: cloud-download y cloud-undo-local bloqueados para el agente (ya fuera de AGENT_MUTATIONS desde r13) · desktop/agent-channels.cjs
- [x] r20 Revisión: AGENT_CHANNELS ya cubre la clasificación (lecturas y mutaciones acordadas; session-add y session-download fuera; guard de pick en main.cjs). Sin cambios en el código · desktop/agent-channels.cjs
- [x] r16 Revisión: data-changed lleva la biblioteca solo si cambió (edit-state local); receptor en preload/ui pendiente (fuera de main.cjs) · desktop/main.cjs
- [x] r23 Revisión: data-changed lleva library solo si cambió (move y edit-state local), no en like/played; receptor en preload/ui pendiente (fuera de main.cjs) · desktop/main.cjs
- [x] r24 Revisión: test de coherencia (canales con handle, herramientas permitidas, tabla desde la lista, sin efectos dialog/shell/clipboard), inactividad del puente y wave-audio en el agente · desktop/test/agent-session.cjs
- [x] r21 Revisión: edit-state ya figura solo en AGENT_READ (no en AGENT_MUTATIONS ni AGENT_MUTATION_CHANNELS); sin cambios en el código · desktop/agent-channels.cjs
- [x] r27 Revisión: CHANNELS de agent-server.cjs alineado con AGENT_CHANNELS (fuera cloud-download y cloud-undo-local); disallowedTools()==[] lo cubre test/agent-session.cjs · desktop/mcp/agent-server.cjs
- [x] r29 Revisión: localState() calcula cloudClient().root una vez fuera del bucle; dataChanged ya solo adjunta library en move/edit-state local · desktop/main.cjs
- [x] r26 Revisión: cloud-download y cloud-undo-local ya fuera de AGENT_CHANNELS (bloqueados desde r13/r19); el agente no puede escanear ni cambiar library.root · desktop/agent-channels.cjs
- [x] r25 Revisión: main.cjs solo llama a startBridge con WAVE_AGENT_BRIDGE=1 (sin variable no hay socket ni ventana; startBridge ya devolvía null). La tabla de canales en handoff.md/spec.md queda para t2/t7/t8 · desktop/main.cjs
- [x] r32 Revisión: el intervalo de 250 ms del progreso no arranca en modo agente · desktop/ui/spotify-remote.js
- [x] r31 Revisión: `startRemote` no sondea Spotify en modo agente (`window.__agentMode`) · desktop/ui/spotify-remote.js
- [x] r33 Revisión: `onDataChanged` no llama a `syncLikes()` en modo agente (`window.__agentMode`) · desktop/ui/app.js
- [x] r35 Revisión: el `setInterval` de `check()` no arranca en modo agente (`window.__agentMode`) · desktop/ui/linked.js
- [x] r30 Fusión con feature/dj-harmonic-descargas: clasificación de canales de feature manda; puente activo por defecto (WAVE_AGENT_BRIDGE=0 lo apaga); `onDataChanged` en preload/app.js; `__agentMode` expuesto desde preload · desktop/
- [x] r38 Revisión: cloud-download y cloud-undo-local fuera de AGENT_MUTATIONS (escanean y pueden cambiar library.root); sin reapertura por la fusión · desktop/agent-channels.cjs
- [x] r39 Revisión: set-folder, set-server y refresh en la lista del agente con confirmAgent: decisión consciente (el diálogo lo abre main sobre la ventana de la persona, no el agente) · desktop/agent-channels.cjs
- [x] r40 Revisión: t8 cubre `handlers.set` en (a) y excluye los canales con CONFIRM del recorrido (d), admitiendo solo `dialog.showMessageBox` en ellos · desktop/test/agent-session.cjs
- [x] r42 Revisión: cloud-download y cloud-undo-local (terminan en scan(client.root)) fuera de AGENT_MUTATIONS y de las herramientas del MCP · desktop/agent-channels.cjs
- [x] r43 Revisión: localState() calcula cloudClient().root y basename una vez fuera del forEach · desktop/main.cjs
- [x] r44 Revisión: runAgent ya no llama a confirmAgent (sin dialog.showMessageBox; CONFIRM vacío) · desktop/main.cjs
- [x] r45 Revisión: set-folder, set-server y refresh fuera de AGENT_MUTATIONS y CONFIRM (ya bloqueados; sin dialog de confirmación) · desktop/agent-channels.cjs
- [x] r46 Revisión: localState() calcula cloudClient().root una vez antes del bucle (ya aplicado en r43) · desktop/main.cjs
- [x] r49 Revisión: en modo agente showSource no carga (refresh, loadServer, spotifyStatus) y DOMContentLoaded salta enrollStatus y loadSyncFolders · desktop/ui/app.js
- [x] r48 Revisión: set-folder, set-server y refresh ya no están en AGENT_MUTATIONS ni en CONFIRM (CONFIRM vacío; confirmAgent queda como no-op hasta retirar sus tests) · desktop/agent-channels.cjs
- [x] r47 Revisión: dataChanged trata edit-state local como mutación (rama muerta corregida; library viaja en data-changed) · desktop/main.cjs
