# Tareas — ffd40665-la-app-sigue-sin-ser-del-todo-negra-en-e

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] ExpandedPlayer
- [ ] toolbar(.hidden, for: .tabBar)
- [ ] waveLibraryStyle WaveLibraryStyle
- [ ] safeAreaInset(edge: .top

## 3. Código
- [x] t1 Ocultar la barra de pestañas con el reproductor grande abierto · ios/Wave/WaveApp.swift · verify: xcodegen generate (en ios/) y xcodebuild build del esquema Wave sin errores; con el reproductor abierto no aparece la tab bar y reaparece al cerrarlo
- [x] t2 Reproductor grande: fondo negro, cabecera transparente sin título y difuminado bajo la carátula · ios/Wave/PlayerViews.swift · verify: xcodebuild build sin errores; en simulador el reproductor grande es negro puro, sin texto «Reproduciendo», con la cabecera transparente sobre la carátula y un degradado a negro al final de la carátula antes de la cola
- [ ] t3 Verificación final y revisión (dep: t1, t2) · ios/project.yml · verify: cd ios && xcodegen generate && xcodebuild -scheme Wave -destination 'generic/platform=iOS Simulator' build; tests de iOS existentes pasan; revisar visualmente claro y oscuro, vertical y horizontal

## 4. Revisión
- [x] Revisar los cambios
- [x] r1 Cabecera del reproductor como overlay(alignment: .top) sobre la carátula
- [x] r2 Fila activa de la cola con Color.white.opacity(0.16): WaveTheme.selected (acento 12 %) no contrasta sobre negro puro
- [x] r4 Cabecera: overlay solo en vertical; en horizontal safeAreaInset(.top) reserva espacio · ios/Wave/PlayerViews.swift
- [x] r5 ignoresSafeArea(edges: .top) en la List y detector atTop: revisado en código (coordinateSpace queda dentro, minY=0 en reposo y negativo al desplazar); falta confirmar en iPhone · ios/Wave/PlayerViews.swift
- [x] r6 Contraste fila activa (white 0.16 sobre negro, PlayerViews.swift:104 y 202): revisado en código, texto blanco sobre ~#292929 legible y coherente con el negro puro; sin cambios; falta confirmar en iPhone
- [x] r7 Ocultar .tabBar con expanded && section == item: revisado en código (se oculta y reaparece con la misma condición, animación atada al mismo valor); falta confirmar en iPhone
- [x] r8 Cabecera del reproductor: padding superior con safeAreaInsets.top en el overlay de portraitPlayer (ignoresSafeArea ampliaba el marco); compila para iPhone 17 Pro, sin capturas
- [x] r10 Cabecera «Cola de reproducción» con fondo Color.black propio (header de Section) · ios/Wave/PlayerViews.swift; compila para iPhone 17 Pro, sin captura
- [x] r12 Sidebar oculta (ancho 0, opacidad 0, accesibilidad off) con el reproductor grande abierto en horizontal; vuelve al cerrar · ios/Wave/WaveApp.swift; compila, sin capturas
