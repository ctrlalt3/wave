# Proposal

## Why

Al descargar desde el iPhone una playlist de 50 canciones solo se ve «Descargando en el servidor: 20 de 50…» y, al terminar, las que no se encontraron. No se sabe qué canciones tiene la lista, cuál se está bajando ni cuáles quedan.

## What Changes

- El estado del trabajo (`GET /api/status/<id>`) añade `songs`: cada canción de la lista con su estado y duración (`queued`, `loading`, `done`, `repeated`, `missing`), la fuente (`beatport`, `soundcloud`, `youtube`) cuando se sabe y el motivo cuando falta. Los campos que ya existen (`total`, `done_count`, `unmatched`, `paths`, `files`, …) no cambian.
- Spotify (canción o playlist, también al actualizar una playlist ligada) rellena `songs` en vivo, canción a canción.
- Playlists de SoundCloud: al terminar, `songs` lista las nuevas y las repetidas que se apartaron. No hay lista en vivo porque `scdl` baja la playlist entera en un solo proceso.
- iOS: la fila de la descarga muestra la canción que se está cargando y un desplegable con la lista agrupada: Cargando, Para importar, No están, Descargadas y Ya estaban. La cabecera muestra la duración total de la playlist («2 h 35 min») y cada canción la suya. La extensión de compartir muestra la canción en curso debajo del contador.
- En la carpeta de una playlist de Spotify seguida, las canciones que no se pudieron bajar aparecen en su sitio de la lista con «Falta» y el motivo, sin poder reproducirse.
- Fuera de alcance: lista en vivo para SoundCloud y Beatport, y la lista en «Playlists ligadas» (allí no se sigue el trabajo).

## Capabilities

### New Capabilities
- `download-song-list`: lista de canciones de un trabajo de descarga por enlace, con el estado, la fuente y el motivo de cada una.

### Modified Capabilities

Ninguna. Amplía el estado que define `external-link-downloads` (cambio `ios-descargas-beatport-spotify`) sin cambiar sus campos.

## Impact

- Servidor: `spotify_beatport.py` (`run()`), `app.py` (`run_scdl_playlist`), tests en `tests/`.
- iOS: `ios/Shared/DownloadLink.swift` (`DownloadStatus`), `ios/Wave/DownloadsView.swift`, `ios/WaveShare/ShareViewController.swift`, `ios/WaveTests/DownloadsTests.swift`.
- Clientes antiguos: ignoran `songs`.
- Despliegue: el servidor y la app pueden ir por separado; sin servidor nuevo, la app se ve como hoy.
