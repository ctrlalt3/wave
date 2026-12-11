# Tareas — b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] WavePlayer.shared
- [ ] WaveApp @main
- [ ] WaveHome section select
- [ ] WaveWidgetStore.group
- [ ] setCategory(.playback
- [ ] MPMusicPlayerController.applicationQueuePlayer
- [ ] ios/scripts/generate-project.py configurations
- [ ] ios/scripts/test-project.py test_same_app_group
- [ ] UIBackgroundModes audio
- [ ] validate-xcode.py -scheme Wave

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] t1 design.md con el diseño de WaveAgent y una checklist de medición · openspec/changes/b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente/design.md · verify: design.md existe, recoge el protocolo (state/act con ejemplos), los límites y la checklist; no menciona Bonjour ni token
- [ ] t2 Target WaveAgent y WaveAgentTests en el generador y en project.yml · ios/project.yml + ios/scripts/generate-project.py + ios/scripts/test-project.py + ios/Wave.xcodeproj/project.pbxproj + ios/Wave.xcodeproj/xcshareddata/xcschemes/WaveAgent.xcscheme + ios/WaveAgent/Info.plist + ios/WaveAgent/WaveAgent.entitlements + ios/WaveAgent/AgentServer.swift + ios/WaveAgentTests/AgentServerTests.swift + ios/Shared/WaveWidgetState.swift · verify: python3 ios/scripts/test-project.py pasa y el pbxproj de Wave/WaveWidgets no cambia en sus settings; xcodebuild -project ios/Wave.xcodeproj -scheme WaveAgent -destination 'generic/platform=iOS' build CODE_SIGNING_ALLOWED=NO compila
- [ ] t3 AgentServer (NWListener en loopback, state/act) y enganche en WaveApp (dep: t2) · ios/WaveAgent/AgentServer.swift + ios/Wave/WaveApp.swift · verify: xcodebuild -scheme WaveAgent -destination 'generic/platform=iOS' build CODE_SIGNING_ALLOWED=NO; xcodebuild -scheme Wave -configuration Release build CODE_SIGNING_ALLOWED=NO sigue compilando
- [ ] t7 Audio que se mezcla en WaveAgent y bloqueo de la biblioteca de Música (dep: t2) · ios/Wave/WavePlayer.swift · verify: xcodebuild -scheme WaveAgent y -scheme Wave -destination 'generic/platform=iOS' build CODE_SIGNING_ALLOWED=NO compilan; en el diff de Wave sin el flag no cambia el comportamiento
- [ ] t5 Tests unitarios del protocolo de AgentServer (dep: t3) · ios/WaveAgentTests/AgentServerTests.swift · verify: xcodebuild build-for-testing -scheme WaveAgent -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO; en el dispositivo: xcodebuild test -scheme WaveAgent -destination 'platform=iOS,name=iPhone 15 Pro' -only-testing:WaveAgentTests
- [ ] t6 Verificación final y handoff (dep: t1, t2, t3, t7, t5) · openspec/changes/b462fbf8-mcp-de-wave-en-ios-con-sesion-de-agente/handoff.md · verify: Release de Wave sin el símbolo AgentServer; nc por iproxy responde con JSON a state y act; test-project.py en verde; el diff no toca la configuración de Wave ni la de WaveWidgets

## 5. Revisión
- [x] Revisar los cambios
- [x] r3 Revisión: `#if WAVE_AGENT return #endif` al inicio de publishWidgetSnapshot · ios/Wave/WidgetPlayback.swift
- [x] r5 Revisión: límite de línea de AgentServer comprobado antes de responder y también en líneas completas · ios/WaveAgent/AgentServer.swift
- [x] r6 Revisión: tests de línea sobredimensionada y dos comandos en un paquete (sin ejecutar: xcodebuild pide aprobación) · ios/WaveAgentTests/AgentServerTests.swift
- [x] r4 Revisión: `throw` incondicional bajo WAVE_AGENT deja código inalcanzable · ios/Wave/WavePlayer.swift
- [x] r8 Revisión: Info.plist de WaveAgent que referencia generate-project.py · ios/WaveAgent/Info.plist
- [x] r14 Revisión: state sanea elapsed/duration no finitos antes de JSONSerialization · ios/WaveAgent/AgentServer.swift
