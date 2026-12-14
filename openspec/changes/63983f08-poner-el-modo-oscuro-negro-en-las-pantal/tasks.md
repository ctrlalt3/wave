# Tareas — 63983f08-poner-el-modo-oscuro-negro-en-las-pantal

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] WaveTheme.background
- [ ] waveColor(0x131312
- [ ] listRowBackground(WaveTheme.surface)
- [ ] systemGroupedBackground

## 3. Código
- [x] t1 Fondo oscuro negro puro en WaveTheme y DESIGN.md · ios/Wave/WaveTheme.swift + DESIGN.md · verify: cd ios && xcodegen generate && xcodebuild -project Wave.xcodeproj -scheme Wave -destination 'generic/platform=iOS Simulator' build compila; grep confirma 0x000000 en WaveTheme.swift y #000000 en DESIGN.md.
- [x] t2 Revisar pantallas con fondo propio que no usan el token · ios/Wave/LocalStorageView.swift + ios/Wave/WaveDockView.swift + ios/Wave/PlayerViews.swift · verify: Build del esquema Wave sin errores; en simulador en modo Oscuro, Biblioteca, Descubrir, Sesión, Ajustes y la hoja de mover/copiar tienen fondo #000000 (captura).
- [ ] t3 Verificación final y tests (dep: t1, t2) · openspec/changes/63983f08-poner-el-modo-oscuro-negro-en-las-pantal/tasks.md + openspec/changes/63983f08-poner-el-modo-oscuro-negro-en-las-pantal/handoff.md · verify: xcodebuild test -project ios/Wave.xcodeproj -scheme Wave -destination 'platform=iOS Simulator,name=iPhone 16' pasa; capturas en oscuro con fondo negro.

## 4. Revisión
- [x] Revisar los cambios
- [x] r2 Revisión: panel (0x20201E), bordes y separadores sobre #000000 · sin cambio de código: border = UIColor.separator (adaptativo, visible sobre negro) y el panel sigue siendo elevación sobre negro; sin dispositivo ni simulador, la comprobación visual queda pendiente
- [x] r3 Revisión: hoja Organizar canciones (LocalStorageView.swift:445-446) · sin cambio de código: ya tiene scrollContentBackground(.hidden) + background(WaveTheme.background); las celdas del Form usan el gris agrupado del sistema (~#1C1C1E) con texto primario, legible sobre negro; sin captura en dispositivo
- [x] r1 Revisión: t3 sin marcar; tests (xcodebuild test) y capturas en oscuro sin ejecutar, falta verificar en iPhone físico (bloqueada: sin simulador iOS disponible)
