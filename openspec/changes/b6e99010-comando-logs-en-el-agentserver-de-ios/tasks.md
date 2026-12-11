# Tareas — b6e99010-comando-logs-en-el-agentserver-de-ios

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] AgentServer.respond switch request.cmd
- [ ] struct Request: Decodable cmd op at value id url queueLimit
- [ ] WavePlayer error @Published ObservableObject
- [ ] #if WAVE_AGENT
- [ ] generate-project.py WaveAgent sources
- [ ] AgentServerTests exchange handle
- [ ] line_too_long invalid_json unknown_cmd

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Ring buffer AgentLog · ios/WaveAgent/AgentLog.swift + ios/Wave.xcodeproj/project.pbxproj · verify: cd ios && python3 scripts/generate-project.py && xcodebuild build -project Wave.xcodeproj -scheme WaveAgent -destination 'generic/platform=iOS Simulator'
- [ ] t2 Comando logs y productores en AgentServer (dep: t1) · ios/WaveAgent/AgentServer.swift · verify: xcodebuild build -scheme WaveAgent OK; con iproxy: echo '{"cmd":"logs"}' | nc 127.0.0.1 7771 devuelve ok:true y entries
- [ ] t3 Tests de AgentLog y comando logs (dep: t1, t2) · ios/WaveAgentTests/AgentLogTests.swift + ios/WaveAgentTests/AgentServerTests.swift · verify: cd ios && xcodebuild test -project Wave.xcodeproj -scheme WaveAgent -destination 'platform=iOS Simulator,name=iPhone 15 Pro'
- [ ] t4 Documentar el protocolo logs · openspec/changes/b6e99010-comando-logs-en-el-agentserver-de-ios/design.md · verify: design.md existe y coincide con los campos implementados en t2
- [ ] t5 Verificación final (dep: t1, t2, t3, t4) · verify: xcodebuild test -scheme WaveAgent y -scheme Wave en verde; strings sobre Wave.app sin coincidencias de AgentLog

## 5. Revisión
- [ ] Revisar los cambios
