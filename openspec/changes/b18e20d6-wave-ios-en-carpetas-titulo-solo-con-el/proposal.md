# Wave iOS: en carpetas, título solo con el título y el artista debajo (en vez del nombre de la playlist)

Tipo: Sugerencia · severidad 25 · ocurrencias 1

## Descripción
En Wave iOS, dentro de una carpeta (servidor y local), cada canción muestra en la línea del título «Artista - Título» y debajo el nombre de la carpeta/playlist.

Quiero: en la línea del título, solo el título de la canción; en la línea de debajo (donde ahora sale el nombre de la playlist), el artista.

Pistas: TrackRow (ios/Wave/LibraryComponents.swift) pinta track.name y track.artist. En local, LocalLibrary pone artist = carpeta (LocalLibrary.swift ~l.657, SyncSessions.swift l.26) y el nombre sale del archivo «Artista - Título». En servidor, app.py usa el artista ID3 o el nombre de carpeta si no hay. Separar «Artista - Título» del nombre de archivo cuando no hay artista real, sin romper búsqueda ni orden por artista.
