# Tareas — 81013503-acceso-al-agentserver-de-ios-por-red-loc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] enum AgentServer
- [ ] NWListener
- [ ] 7771
- [ ] stateUpdateHandler backoff
- [ ] retryDelay
- [ ] func handle(_ line: Data
- [ ] NSLocalNetworkUsageDescription
- [ ] NSBonjourServices
- [ ] WAVE_AGENT
- [ ] agent_info
- [ ] SecRandomCopyBytes
- [ ] test_agent_target_is_isolated_from_wave_and_widgets

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Claves de red local en el Info.plist de WaveAgent (BLOQUEADA: falta fusionar b462fbf8 y hacer el rebase) · ios/scripts/generate-project.py + ios/scripts/test-project.py + ios/WaveAgent/Info.plist + ios/Wave.xcodeproj/project.pbxproj · verify: python3 ios/scripts/test-project.py pasa y git diff muestra las claves nuevas solo en ios/WaveAgent/Info.plist
- [ ] t2 Contrato de acceso LAN en design.md · openspec/changes/81013503-acceso-al-agentserver-de-ios-por-red-loc/design.md · verify: design.md recoge opt-in, Channel, ConnectionContext, auth y 5 s, el corte del bucle, el token y el Keychain, agent_info, TXT v=1, límites, permiso denegado y checklist. No cambia 7771, los 64 KB de loopback, state, act ni handle(_:) de b462fbf8
- [ ] t3 AgentServer: Channel LAN con Bonjour y autenticación por token (BLOQUEADA) (dep: t1, t2) · ios/WaveAgent/AgentServer.swift · verify: xcodebuild -project ios/Wave.xcodeproj -scheme WaveAgent -destination 'generic/platform=iOS' build CODE_SIGNING_ALLOWED=NO compila; -scheme Wave -configuration Release también, y strings del binario no contiene AgentServer ni agent.lan
- [ ] t4 Tests de autenticación del protocolo (BLOQUEADA) (dep: t3) · ios/WaveAgentTests/AgentServerTests.swift · verify: xcodebuild build-for-testing -scheme WaveAgent -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO; en dispositivo: xcodebuild test -only-testing:WaveAgentTests
- [ ] t5 Verificación final y handoff (BLOQUEADA) (dep: t1, t2, t3, t4) · openspec/changes/81013503-acceso-al-agentserver-de-ios-por-red-loc/handoff.md + openspec/changes/81013503-acceso-al-agentserver-de-ios-por-red-loc/tasks.md · verify: test-project.py en verde, los dos xcodebuild compilan y la checklist de design.md se cumple en el dispositivo

## 5. Revisión
- [ ] Revisar los cambios
