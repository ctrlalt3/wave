# Design

## Context

- `sync_scheduler.Scheduler` recorre `sources.json` y llama a `app.refresh_source(folder, url)`, que hoy siempre ejecuta `run_scdl_playlist`. `_finish_sync` registra resultado, historial y reintentos. Solo admite carpetas de primer nivel.
- `spotify_beatport.run` lee la playlist (cuenta conectada o página pública, máx. 100), busca cada canción en Beatport (`beatport_match`, umbral 0,62) e importa con `_import_downloads`. No recuerda qué descargó.
- Métodos de SoundCloud ya presentes: `scdl --onlymp3` (descarga), `soundcloud_stream._api` (búsqueda en api-v2, con `duration` y `policy`) y `yt-dlp` (listados).
- iOS envía siempre `folder`; el valor por defecto es `Descargas` (`DownloadDestination.fallback`).

## Goals / Non-Goals

**Goals:** reutilizar programador, trabajos, importador y puntuación; ningún paso nuevo para el usuario.

**Non-Goals:** descargar el archivo original WAV/FLAC de SoundCloud (se sigue bajando MP3, así que esas canciones no llevan etiqueta); pasar las playlists de SoundCloud por Beatport; refrescos en paralelo.

## Decisions

1. **El alta ocurre en `POST /api/download`.** Playlist de Spotify o set de SoundCloud (`/sets/`) con carpeta vacía o `Descargas`: se obtiene el nombre (Spotify: API con cuenta o `entity.name` de la página pública; SoundCloud: `yt-dlp --flat-playlist --playlist-items 1 --print playlist_title`), se elige carpeta con `_free_playlist_folder(..., follow=True)`, se crea, se guarda la fuente y se lanza el refresco ya reclamado. Alternativa descartada: interruptor «Seguir» en las apps, que añade un paso y toca dos interfaces.

2. **Un solo punto de despacho.** `refresh_source` y `_start_sync` eligen según `link_downloads.parse_link(url)`: Spotify va a `spotify_beatport`; el resto a `run_scdl_playlist`. El estado de los trabajos de refresco se guarda con `_save_job` para que iOS pueda consultarlo desde cualquier worker (hoy `run_scdl_playlist` lo tiene solo en memoria).

3. **Memoria de lo descargado en la fuente.** `sources.json` guarda `done: {"Artistas – Título": relPath}` y `unmatched: [{title, reason}]`. La clave es el texto `original` de cada canción, disponible con cuenta y con página pública; el ID de Spotify no está garantizado en la segunda. Las claves de `done` se saltan sin buscar; `removed` son los archivos de `done` cuya clave ya no está en la lista, solo con lectura completa. `done` se guarda también si el refresco falla a medias. Alternativa descartada: comparar nombres de archivo, que no coinciden con los títulos de Spotify.

4. **Respaldo dentro del bucle de `spotify_beatport.run`.** Se activa sin coincidencia en Beatport o con `LinkError` de la descarga; no con `SetupError` ni cuando falla la búsqueda (error de red: se reintenta en el siguiente refresco). Módulo nuevo `soundcloud_match.py`: busca en `search/tracks`, puntúa y descarga el `permalink_url` (validado con `is_soundcloud_url`) con `scdl --onlymp3` en la carpeta temporal.

5. **Criterio estricto de coincidencia.** Se reutiliza `beatport_match.score`, con el prefijo «Artista - » del título de SoundCloud y el usuario que sube como artistas candidatos. Aceptar exige todo: puntuación ≥ 0,82 (no 0,62); duración a ±5 s; `policy` distinta de `BLOCK`/`SNIP`; y que el candidato no tenga palabras de versión (remix, edit, bootleg, flip, vip, mashup, sped up, slowed, nightcore, live, instrumental, karaoke, cover) que no estén en el original, porque la puntuación sola deja pasar remixes no pedidos (0,88). `_song` pasa a incluir la duración.

6. **Etiqueta decidida por la extensión en el cliente.** Mac: un helper que mira `filename` y se usa en la tabla, la vista de columnas, la cola y Sesión. iOS: en `TrackRow`, que cubre todas las listas. Sin cambios de API.

## Risks / Trade-offs

- [La página pública podría no dar la duración] → sin duración no hay respaldo; verificar con un enlace real y, si falta, conectar la cuenta.
- [Sin cuenta conectada solo se ven 100 canciones, y las nuevas van al final] → mostrar el aviso de lista parcial; conectar la cuenta lo resuelve.
- [Criterio estricto deja canciones sin bajar] → preferible a bajar la equivocada; se listan y se reintentan.
- [Un refresco largo de Spotify (hasta 60 min) retrasa los demás] → aceptado; solo la primera descarga es larga.
- [Reintentar las no encontradas gasta búsquedas en cada refresco] → volumen pequeño con intervalo de 6 h.
- [Quien quería bajar una playlist una sola vez a «Descargas» ahora la liga] → puede pausarla o elegir otra carpeta.

## Migration Plan

Desplegar servidor y reiniciar. Las fuentes existentes no cambian. Para revertir, volver al código anterior y quitar de `sources.json` las fuentes de `open.spotify.com`.
