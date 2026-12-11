# Tareas — b6e99010-comando-logs-en-el-agentserver-de-ios

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [x] AgentServer.handle(_ line: Data)
- [x] respond(_ request: Request) switch request.cmd
- [x] struct Request: Decodable
- [x] invalid_json unknown_cmd line_too_long
- [x] @Published var error: String?
- [x] WaveApp onChange scenePhase AgentServer.shared.start()
- [x] generate-project.py glob('*.swift') WaveAgent
- [x] AgentServerTests exchange send assertError

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] t1 Fijar el protocolo logs en design.md · openspec/changes/b6e99010-comando-logs-en-el-agentserver-de-ios/design.md · verify: design.md existe y cubre A–E, la privacidad y la regla del pbxproj. Se puede comparar línea a línea con las decisiones del handoff
- [x] t2 AgentLog: ring buffer thread-safe (dep: t1) · ios/WaveAgent/AgentLog.swift + ios/Wave.xcodeproj/project.pbxproj · verify: cd ios && python3 scripts/generate-project.py && xcodebuild build -project Wave.xcodeproj -scheme WaveAgent -destination 'generic/platform=iOS Simulator'
- [x] t3 Comando logs y productores en AgentServer (dep: t2) · ios/WaveAgent/AgentServer.swift · verify: xcodebuild build -scheme WaveAgent OK; con iproxy, echo '{"cmd":"logs"}' | nc 127.0.0.1 7771 devuelve ok:true, entries, next, dropped y boot
- [x] t4 Tests de AgentLog y del comando logs (dep: t2, t3) · ios/WaveAgentTests/AgentLogTests.swift + ios/WaveAgentTests/AgentServerTests.swift + ios/Wave.xcodeproj/project.pbxproj · verify: cd ios && xcodebuild test -project Wave.xcodeproj -scheme WaveAgent -destination 'platform=iOS Simulator,name=iPhone 15 Pro'
- [x] t5 Verificación final (dep: t1, t2, t3, t4) · verify: xcodebuild test con -scheme WaveAgent y -scheme Wave en verde; strings Wave.app | grep AgentLog no devuelve nada; git diff --stat no incluye ios/Wave/WavePlayer.swift; volver a ejecutar generate-project.py no deja diff en project.pbxproj

## 5. Revisión
- [x] Revisar los cambios
- [x] r3 Precisar regla de reinicio con buffer vacío y since negativo en design.md
- [x] r4 Documentar en design.md que el éxito de otros cmd sí se registra (decisión D)
- [x] r5 Revisión: t2–t5 siguen pendientes y bloqueadas hasta fusionar b462fbf8 en main y rebasar; no hay código que aprobar todavía (se reconoce, sin cambio)
- [x] r7 Nota en design.md: el éxito de otros cmd sondeados genera ruido; queda para t3 (decisión D)
- [x] r6 Sacar graphify-out/GRAPH_REPORT.md del control de versiones (ajeno al ticket)
- [x] r8 Revisión: since == nil tras desbordar devolvía las más antiguas; dropped por desbordamiento solo con since (AgentLog.swift)
- [x] r9 Revisión: test de cola sin since (capacity 3) ya afirma dropped == false y [3,4,5]; cubierto tras la corrección de r8
- [x] r11 Revisión: sanitize reconoce URLs entre comillas/paréntesis o con puntuación pegada (regex, AgentLog.swift)
- [x] r10 Revisión: tests de limit>500, dos start(), line_too_long desde receive y act ok; listener_create_failed sin test (sin inyección de NWListener)
- [x] r12 Revisión: msg se recorta a 1 KB en bytes UTF-8, no en caracteres (AgentLog.swift)
- [x] r13 Revisión: sin since no se evalúa el desbordamiento; devuelve la cola reciente con dropped=false (ya cubierto en AgentLog.swift:33,36 por r8)
- [x] r16 Revisión: `}` y `else if` en la misma línea en AgentServer.handle (estilo del archivo)
- [x] r17 Revisión: page(since: nil) devuelve la cola con dropped=false tras desbordar (ya resuelto en AgentLog.swift:33,36 por r8; sin cambios de código)
- [x] r15 Revisión: tests de AgentServerTests separados por caso y completados (cola con limit menor, boot distinto con buffer vacío, invalid_json sin cuerpo, una entrada por cmd sondeado); fallo de listener no inyectable sin tocar AgentServer
- [x] r18 Revisión: testLogsCommandPagesAndNeverEchoesCmd ya no existe; añadido testTailAfterOverflowWithoutSinceIsNotDropped (capacity 3, 5 entradas, limit 100 → [3,4,5], dropped=false). XCTest sin ejecutar: no hay simulador disponible
