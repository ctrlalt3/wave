# Tareas — b18e20d6-wave-ios-en-carpetas-titulo-solo-con-el

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] artist: folder
- [ ] meta.get("artist") or folder_name
- [ ] Música local
- [ ] var track: WaveTrack
- [ ] SessionIndex.name
- [ ] TrackSort.artist
- [ ] localizedStandardContains(query) artist

## 3. Código
- [x] t1 Helper iOS que parte «Artista - Título» y aplicarlo en local y sesión · ios/Wave/WaveAPI.swift + ios/Wave/LocalLibrary.swift + ios/Wave/SyncSessions.swift + ios/WaveTests/LocalLibraryTests.swift · verify: xcodebuild test -project ios/Wave.xcodeproj -scheme Wave -destination 'platform=iOS Simulator,name=iPhone 16' -only-testing:WaveTests/LocalLibraryTests pasa; en el simulador, dentro de una carpeta local se ve el título solo y el artista debajo.
- [x] t2 Backend: folder_tracks parte el stem cuando no hay artista ID3 · app.py + tests/test_folder_tracks.py · verify: python3 -m unittest tests.test_folder_tracks -v y python3 -m unittest discover tests -v en verde
- [ ] t3 Verificación final y revisión de usos de track.name (dep: t1, t2) · verify: python3 -m unittest discover tests -v y la suite WaveTests en verde; capturas de las tres vistas con el título solo y el artista debajo; handoff.md actualizado

## 4. Revisión
- [ ] Revisar los cambios
