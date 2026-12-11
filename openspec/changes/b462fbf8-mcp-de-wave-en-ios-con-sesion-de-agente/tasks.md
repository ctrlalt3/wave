# Tareas — b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] 858ca1b5
- [ ] desktop/mcp/server.cjs register tools
- [ ] desktop/mcp/interact.cjs pageSnapshot pageAct
- [ ] desktop/mcp/harness.cjs effect external
- [ ] openspec/specs/debug-mcp/spec.md Interacción con la interfaz
- [ ] WavePlayer.shared
- [ ] WaveApp @main
- [ ] ios/scripts/generate-project.py
- [ ] group.app.wave.music
- [ ] UIBackgroundModes audio AVAudioSession

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Prueba de viabilidad en iPhone físico y design.md · openspec/changes/b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente/design.md · verify: design.md con el resultado medido en el dispositivo y la decisión aprobada por la persona
- [ ] t2 Variante Debug «Wave Agent» con su propio bundle id y App Group (dep: t1) · ios/project.yml + ios/scripts/generate-project.py + ios/Info.plist · verify: xcodegen generate && xcodebuild -scheme WaveAgent -destination 'generic/platform=iOS' build
- [ ] t3 AgentServer solo para DEBUG dentro de la app (dep: t2) · ios/Wave/AgentServer.swift + ios/Wave/WaveApp.swift · verify: xcodebuild test -scheme WaveAgent en el iPhone 15 Pro; un nc por iproxy responde a snapshot
- [ ] t4 Herramientas ios_* en el MCP wave-debug (dep: t1) · desktop/mcp/ios.cjs + desktop/mcp/server.cjs · verify: npm --prefix desktop test (si existe) y llamada MCP ios_snapshot contra el dispositivo
- [ ] t5 Tests unitarios del protocolo del AgentServer (dep: t3) · ios/WaveTests/AgentServerTests.swift · verify: xcodebuild test -scheme Wave -only-testing:WaveTests/AgentServerTests
- [ ] t6 Verificación final en el iPhone 15 Pro y handoff (dep: t2, t3, t4, t5) · openspec/changes/b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente/handoff.md · verify: Compilar en Release no incluye AgentServer; ios_snapshot e ios_act funcionan en el dispositivo; la app Wave no cambia

## 5. Revisión
- [ ] Revisar los cambios
