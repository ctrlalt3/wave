# Tareas — 81013503-acceso-al-agentserver-de-ios-por-red-loc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] enum AgentServer
- [ ] NWListener
- [ ] 7771
- [ ] agent_info
- [ ] NSLocalNetworkUsageDescription
- [ ] NSBonjourServices
- [ ] WAVE_AGENT
- [ ] test_agent_target_is_isolated_from_wave_and_widgets
- [ ] SecRandomCopyBytes
- [ ] AgentNavigation
- [ ] UserDefaults.standard wave.server

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Claves de red local en el Info.plist de WaveAgent · ios/scripts/generate-project.py + ios/scripts/test-project.py + ios/WaveAgent/Info.plist + ios/Wave.xcodeproj/project.pbxproj · verify: python3 ios/scripts/test-project.py pasa; git diff muestra las claves nuevas solo en ios/WaveAgent/Info.plist
- [ ] t2 Contrato de acceso LAN en design.md · openspec/changes/81013503-acceso-al-agentserver-de-ios-por-red-loc/design.md · verify: design.md recoge auth, token, Bonjour, opt-in y checklist, y no contradice el design.md de b462fbf8
- [ ] t3 AgentServer: listener LAN con Bonjour y autenticación por token (dep: t1, t2) · ios/WaveAgent/AgentServer.swift · verify: xcodebuild -project ios/Wave.xcodeproj -scheme WaveAgent -destination 'generic/platform=iOS' build CODE_SIGNING_ALLOWED=NO compila; -scheme Wave -configuration Release también
- [ ] t4 Tests de autenticación del protocolo (dep: t3) · ios/WaveAgentTests/AgentServerTests.swift · verify: xcodebuild build-for-testing -scheme WaveAgent -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO; en dispositivo: xcodebuild test -only-testing:WaveAgentTests
- [ ] t5 Verificación final y handoff (dep: t1, t2, t3, t4) · openspec/changes/81013503-acceso-al-agentserver-de-ios-por-red-loc/handoff.md + openspec/changes/81013503-acceso-al-agentserver-de-ios-por-red-loc/tasks.md · verify: test-project.py en verde, los dos xcodebuild compilan y la checklist de design.md se cumple en el iPhone 15 Pro

## 5. Revisión
- [ ] Revisar los cambios
