# Proposal

## Why

El usuario quiere añadir una canción a una playlist en Spotify o SoundCloud y que el servidor la descargue solo, en una carpeta con el nombre de la playlist. Hoy el servidor solo vigila playlists de SoundCloud; las de Spotify se descargan una vez, y las canciones que no están en Beatport se quedan sin descargar.

## What Changes

- Pegar el enlace de una playlist de Spotify o SoundCloud en el flujo de descarga actual, sin elegir carpeta (destino «Descargas»), crea una carpeta con el nombre de la playlist, descarga las canciones y deja la playlist ligada. Con otra carpeta elegida, la descarga sigue siendo de una sola vez, como hoy.
- El programador existente refresca también las playlists de Spotify ligadas, con la misma frecuencia, pausa, historial, avisos y reintentos que las de SoundCloud, y solo descarga lo nuevo.
- Una canción de Spotify que no está en Beatport (o que Beatport no deja descargar) se busca en SoundCloud y se descarga solo si coincide con seguridad (artista, título, versión y duración).
- La sección «Playlists ligadas» del Mac muestra también las de Spotify y las canciones que no se han encontrado.
- Las canciones `.wav` y `.flac` llevan la etiqueta «Audio Fidelity» en Mac e iOS.

## Capabilities

### New Capabilities
- `playlist-auto-download`: alta y refresco automático en el servidor de playlists de Spotify y SoundCloud, cada una en su carpeta.
- `soundcloud-fallback`: descarga desde SoundCloud de las canciones de Spotify que no se consiguen en Beatport.
- `audio-fidelity-label`: etiqueta visible en las canciones sin pérdida.

### Modified Capabilities
<!-- Ninguna en openspec/specs/. Este cambio amplía requisitos de cambios aún sin archivar (ver Impact). -->

## Impact

- **Servidor**: `app.py` (alta desde `/api/download`, `refresh_source`, `/api/sources`, `/api/playlist/sync`), `spotify_beatport.py`, nuevo módulo pequeño para buscar en SoundCloud reutilizando `soundcloud_stream.py`, `beatport_match.py` (puntuación) y `scdl`. `sources.json` gana campos; los registros actuales siguen valiendo. Sin dependencias nuevas.
- **Mac**: `desktop/ui/linked.js`, `desktop/ui/index.html`, filas de canciones en `desktop/ui/`.
- **iOS**: `ios/Wave/LibraryComponents.swift` (`TrackRow`). El flujo de descarga no cambia.
- **Cambios sin archivar**: amplía `external-link-downloads` (`ios-descargas-beatport-spotify`), que hoy deja sin descargar lo que no está en Beatport, y `playlist-auto-sync` (`streaming-playlist-sync`), que solo descarga de SoundCloud.
- **Fuera de alcance**: playlists de Beatport ligadas, interfaz web (`static/`), botón nuevo en Mac o iOS para ligar playlists de Spotify, «Me gusta» de Spotify.
