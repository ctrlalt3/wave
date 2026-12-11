# Proposal

## Why

En iOS solo se puede descargar pegando enlaces de SoundCloud. La música de Beatport, y las playlists de Spotify pasadas a Beatport, obligan hoy a ir al Mac.

## What Changes

- iOS acepta además enlaces de canción y playlist de Beatport y de Spotify en la pantalla Descargas.
- El servidor descarga los enlaces de Beatport con `beatportdl`, en la carpeta elegida, igual que con SoundCloud.
- Para Spotify, el servidor lee las canciones (cuenta conectada o página pública), busca cada una en Beatport y descarga las coincidencias. Spotify no se descarga.
- La app informa del progreso y de las canciones sin coincidencia o fallidas.
- La ubicación de `beatportdl` en el servidor es configurable (`BEATPORTDL_DIR`); si falta, la descarga falla con un mensaje claro.
- Fuera de alcance: álbumes, lanzamientos, charts, artistas y sellos; revisar o corregir coincidencias a mano; playlists ligadas de Beatport o Spotify; cambios en la app de Mac o en la web.

## Capabilities

### New Capabilities
- `external-link-downloads`: descarga en el servidor, desde iOS, de enlaces de Beatport y Spotify (vía Beatport), con validación del enlace y aviso de lo que no se pudo bajar.

### Modified Capabilities

Ninguna en `openspec/specs/`. La capacidad `url-downloads` vive en el cambio sin archivar `rediseno-ios-sesion`; este cambio amplía su escenario «URL no admitida».

## Impact

- Servidor: módulos nuevos `link_downloads.py`, `beatport_match.py` y `spotify_beatport.py`; un enganche mínimo en `app.py`. `wave_security.py` no cambia. Sin dependencias Python nuevas.
- iOS: `ios/Wave/Downloads.swift`, `ios/Wave/DownloadsView.swift`, `ios/WaveTests/DownloadsTests.swift`.
- API: `POST /api/download` acepta más hosts; `GET /api/status/<id>` añade `total`, `done_count`, `unmatched` y `partial`. Compatible con los clientes actuales.
- Sistema: `beatportdl` instalado en el servidor Ubuntu con sesión propia y plan de streaming de Beatport activo. nginx no cambia.
