# Tasks

No tocar `app.py` hasta la tarea 4.1 (otra sesión lo está editando). No tocar `wave_security.py` ni `desktop/ui/`.

## 1. Servidor: Beatport

- [x] 1.1 Crear `link_downloads.py` con `parse_link` (hosts, rutas y URL canónica de la decisión 2 del design, Beatport y Spotify)
- [x] 1.2 En `link_downloads.py`, ejecutar `beatportdl` desde `BEATPORTDL_DIR`: comprobaciones con error claro, flock, foto antes/después, mover a temporal, importar con la función recibida, `unmatched` en fallos parciales y timeout (decisión 3)
- [x] 1.3 Crear `tests/test_link_downloads.py` con un `beatportdl` simulado: enlaces válidos y maliciosos, reescritura de `/library/playlists/`, falta binario/config/sesión, éxito, fallo parcial, fallo total sin restos, EOF no es error; verificar con `python3 -m unittest discover tests -v`

## 2. Servidor: Spotify → Beatport

- [x] 2.1 Crear `beatport_match.py`: token (renovación atómica bajo el lock), búsqueda, y port de `splitTitle`, `score` y `findOnBeatport`
- [x] 2.2 Crear `spotify_beatport.py`: lectura con `spotify_account.Account` y respaldo por el embed, descarga pista a pista con `link_downloads`, progreso, `unmatched`, `partial` y límite de 60 minutos; conectarlo al dispatch de `link_downloads`
- [x] 2.3 Crear `tests/test_spotify_beatport.py` sin red: casos de puntuación de `desktop/test/playlist-convert.test.cjs`, renovación de token, cuenta conectada, embed con 100 pistas, coincidencias parciales y ninguna, fallo de una pista sin detener las demás; verificar con `python3 -m unittest discover tests -v`
- [x] 2.4 Documentar en `README.md` la instalación de `beatportdl` en el servidor (`BEATPORTDL_DIR`, `downloads_directory` dedicada, inicio de sesión, `chmod 600`) y cambiar «Spotify no se descarga» por la descarga vía Beatport

## 3. iOS

- [x] 3.1 Ampliar `DownloadLink.normalize` y el mensaje de rechazo en `ios/Wave/Downloads.swift` a Beatport y Spotify
- [x] 3.2 Decodificar `total`, `done_count`, `unmatched` y `partial` en `DownloadStatus`; plazo de 65 minutos para Beatport y Spotify
- [x] 3.3 En `ios/Wave/DownloadsView.swift`, mostrar progreso «n de total», aviso de lista incompleta y las canciones que faltan; cambiar el texto del campo; pasar los textos por `humanizer`
- [ ] 3.4 Ampliar `ios/WaveTests/DownloadsTests.swift` (enlaces aceptados y rechazados, estado con y sin los campos nuevos; el caso de Spotify deja de ser rechazo) y ejecutar `xcodegen` + `xcodebuild test` en el iPhone 15 Pro físico

## 4. Enganche (la última)

- [x] 4.1 Cuando la otra sesión haya terminado con `app.py`: enganchar `link_downloads` en `start_download` con el parámetro `runner` en `_start_folder_download` y la exigencia de dispositivo (decisión 1); añadir tests de ruta (401 sin token, carpeta por defecto, SoundCloud sin cambios) y verificar con `python3 -m unittest discover tests -v`
