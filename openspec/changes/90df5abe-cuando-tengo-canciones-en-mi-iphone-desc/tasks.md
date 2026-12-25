# Tareas — 90df5abe-cuando-tengo-canciones-en-mi-iphone-desc

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] localCopy cloudPath cloudServer LocalSong
- [ ] PlaybackSong.server
- [ ] ServerLibraryView connected folders
- [ ] sessionCopy sessionSong
- [ ] WaveConnectivity.connected audioURL

## 3. Código
- [x] t1 Resolver copia local de una pista del servidor · ios/Wave/LocalLibrary.swift · verify: xcodebuild build compila; el test de t4 pasa
- [x] t2 Preferir copia local al reproducir y listar sin conexión (dep: t1) · ios/Wave/WaveApp.swift · verify: En simulador con servidor desconectado: la sección del servidor muestra carpetas descargadas y se reproducen; conectado, usa la copia local
- [x] t3 Sesión: usar copia de la biblioteca local (dep: t1) · ios/Wave/SyncSessions.swift + ios/Wave/SessionView.swift · verify: Una canción de sesión bajada por la biblioteca local se reproduce sin conexión y muestra «En este iPhone»
- [x] t6 `LocalLibrary.song(for:api:)` (copia local si existe y su archivo está, si no el servidor) usada en ServerFolderView, Historial y Descubre · ios/Wave/LocalLibrary.swift + WaveApp.swift + PlaybackHistory.swift + DiscoverView.swift · verify: tests de song(for:) en LocalLibraryOfflinePlaybackTests pasan
- [x] t4 Tests de reproducción offline (dep: t1, t3) · ios/WaveTests/SessionTests.swift + ios/WaveTests/LocalLibraryOfflinePlaybackTests.swift · verify: xcodebuild test -scheme Wave (destino simulador) pasa los tests nuevos
- [x] t5 Verificación final (dep: t1, t2, t3, t4) · ios/project.yml · verify: cd ios && xcodegen && xcodebuild test -scheme Wave -destination 'platform=iOS Simulator,name=iPhone 16' sin fallos; revisar que no se edita Wave.xcodeproj a mano

## 4. Revisión
- [x] Revisar los cambios
- [x] r1 Tests de LocalLibrary con raíz temporal (init(root:)) · ios/WaveTests/LocalLibraryOfflinePlaybackTests.swift
- [x] r4 Ejecutar tests offline · ios/WaveTests/LocalLibraryOfflinePlaybackTests.swift · hecho el 2026-12-11 en Mac Catalyst (ver handoff). Antes estaba bloqueado: no hay runtime de simulador y el perfil de firma no incluye el Mac; solo `build-for-testing` (iOS Simulator, sin firma) compila OK
- [x] r3 downloadedFolders agrupa por song.folder · ios/Wave/WaveApp.swift
- [ ] Prueba manual en el iPhone con «Conectado» apagado: la hace la persona al instalar
