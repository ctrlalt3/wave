# Tasks

Tocar solo los archivos de este cambio. Sin commits. `Wave.xcodeproj` se regenera con `xcodegen`.

## 1. Servidor

- [x] 1.1 `spotify_beatport.run()`: lista `songs` con estado, fuente y motivo, guardada en cada `progress()`; marcar `loading` al empezar cada canción y al cambiar de fuente · verify: tests de `tests/test_spotify_beatport.py`
- [x] 1.2 `app.py` `run_scdl_playlist`: `songs` al terminar (nuevas `done`/`soundcloud`, duplicados `repeated`) · verify: test en `tests/`
- [x] 1.3 `.venv/bin/python -m unittest discover tests` en verde

## 2. iOS

- [x] 2.1 `DownloadStatus.Song` y `songs` en `ios/Shared/DownloadLink.swift`; agrupado y canción en curso · verify: `DownloadsTests`
- [x] 2.2 `DownloadsView`: canción en curso y desplegable agrupado; sin `songs`, como antes · verify: build
- [x] 2.3 Extensión de compartir: línea con la canción en curso · verify: build
- [x] 2.4 Textos revisados con `humanizer`

## 2b. Duración de la playlist

- [x] 2b.1 Servidor: `duration` (segundos, redondeada) en cada entrada de `songs` de Spotify; se omite si es 0 · verify: `test_song_from_soundcloud_says_so`
- [x] 2b.2 iOS: `Song.duration`/`length` («m:ss»), `totalDuration` («2 h 35 min», «48 min») y `songListTitle`; la fila muestra la duración · verify: `testPlaylistDurationInHoursAndMinutes`

## 2c. Las que faltan en la carpeta seguida

- [x] 2c.1 Servidor: `after` en cada `unmatched` de una playlist seguida (archivo existente anterior en la lista de Spotify); llega a `sources.json` y a `/api/sources` · verify: `test_a_missing_song_knows_which_file_it_follows`
- [x] 2c.2 iOS: `Missing.after`, `FolderEntry.merge` y filas «Falta · motivo» en `ServerFolderView` (no reproducibles, fuera del modo edición; ocultas con filtros) · verify: `testMissingSongsGoWhereThePlaylistHasThem`
- [ ] 2c.3 Probar en el iPhone con una playlist seguida que tenga canciones sin encontrar (las playlists sincronizadas antes del despliegue no tienen `after` hasta su próxima actualización: salen al principio)

## 3. Despliegue (con permiso del usuario)

- [ ] 3.1 Servidor: `md5sum` de `spotify_beatport.py` y `app.py` contra `~/services/wave`, copia `.bak-<fecha>`, subir y reiniciar `sounddrop.service` sin trabajos `downloading` en `.wave-jobs/`
- [ ] 3.2 iOS: `scripts/install-guard.sh check ios`, instalar en el iPhone 15 Pro, `mark`; probar con una playlist de Spotify

## Pendiente (fuera de este cambio)

- Lista en vivo para playlists de SoundCloud: habría que listar la playlist antes (p. ej. con la API de SoundCloud) y bajar canción a canción en vez de un solo `scdl`.
- Las que faltan en las carpetas abiertas desde «Mi iPhone» (`LocalTracksView`): hoy solo en la vista del servidor.
- Duración en playlists de SoundCloud: `scdl` no la da; habría que leerla de la API del set o de los archivos (p. ej. con mutagen) al terminar.
- `songs` para enlaces de Beatport (`link_downloads._download_beatport`) y descargas sueltas de SoundCloud (`run_scdl_into_folder`).
- Lista en «Playlists ligadas» al pulsar «Actualizar ahora»: hoy no sigue el trabajo, solo `last_sync`.
