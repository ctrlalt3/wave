# Tareas — b6e99010-comando-logs-en-el-agentserver-de-ios

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] AgentServer.respond switch request.cmd
- [ ] struct Request: Decodable cmd
- [ ] invalid_json unknown_cmd line_too_long
- [ ] @Published var error: String? WavePlayer
- [ ] #if WAVE_AGENT
- [ ] generate-project.py WaveAgent
- [ ] AgentServerTests exchange
- [ ] NWListener stateUpdateHandler failed

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Ring buffer AgentLog · ios/WaveAgent/AgentLog.swift + ios/Wave.xcodeproj/project.pbxproj · verify: cd ios && python3 scripts/generate-project.py && xcodebuild build -project Wave.xcodeproj -scheme WaveAgent -destination 'generic/platform=iOS Simulator'
- [ ] t2 Comando logs y productores en AgentServer (dep: t1) · ios/WaveAgent/AgentServer.swift · verify: xcodebuild build -scheme WaveAgent OK; con iproxy: echo '{"cmd":"logs"}' | nc 127.0.0.1 7771 devuelve ok:true, entries, next, dropped
- [ ] t3 Tests de AgentLog y comando logs (dep: t1, t2) · ios/WaveAgentTests/AgentLogTests.swift + ios/WaveAgentTests/AgentServerTests.swift · verify: cd ios && xcodebuild test -project Wave.xcodeproj -scheme WaveAgent -destination 'platform=iOS Simulator,name=iPhone 15 Pro'
- [ ] t4 Documentar protocolo logs en design.md (dep: t2) · openspec/changes/b6e99010-comando-logs-en-el-agentserver-de-ios/design.md · verify: design.md existe y sus campos coinciden con los implementados en t2
- [ ] t5 Verificación final (dep: t1, t2, t3, t4) · verify: xcodebuild test -scheme WaveAgent y -scheme Wave en verde; strings sobre Wave.app sin coincidencias de AgentLog; git diff --stat sin ios/Wave/WavePlayer.swift

## 5. Revisión
- [ ] Revisar los cambios
