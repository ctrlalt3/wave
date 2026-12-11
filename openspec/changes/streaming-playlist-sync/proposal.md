# Proposal

## Why

En Wave para Mac, Spotify solo busca canciones y las abre fuera de la app. SoundCloud solo existe como descargador, y las playlists del servidor ligadas a SoundCloud solo se actualizan pulsando a mano. El usuario quiere escuchar Spotify y SoundCloud dentro de Wave y que sus playlists estén siempre al día desde el servidor.

## What Changes

- **Spotify dentro de Wave** (requiere Spotify Premium): conectar la cuenta una vez y reproducir canciones, álbumes y playlists desde Wave. El sonido lo da la app de Spotify del Mac (o cualquier dispositivo Spotify Connect) y Wave hace de mando: reproducir, pausar, siguiente, anterior, posición, volumen y cola.
- **Tus playlists de Spotify en Wave**: el servidor guarda la conexión y mantiene actualizadas tus playlists y canciones guardadas. Cada canción indica si ya la tienes en el servidor o en el Mac. Si no la tienes, enlaza con la búsqueda de Beatport del cambio `beatport-search-preview`.
- **SoundCloud en streaming desde el servidor**: buscar en SoundCloud y escuchar canciones y sets en el reproductor de Wave sin descargarlos. El servidor resuelve y sirve el audio.
- **Playlists siempre actualizadas**: el servidor revisa periódicamente cada playlist ligada a una fuente (SoundCloud ahora; Spotify como lista de seguimiento) y descarga lo nuevo de SoundCloud. Mac e iPhone ven los cambios y un aviso «N canciones nuevas en …». Frecuencia y pausa por playlist configurables.

## Capabilities

### New Capabilities
- `spotify-playback`: conexión de la cuenta de Spotify, reproducción controlada desde Wave y playlists de Spotify del usuario.
- `soundcloud-streaming`: búsqueda y escucha de SoundCloud en Wave a través del servidor, sin descargar.
- `playlist-auto-sync`: actualización periódica en el servidor de las playlists ligadas a fuentes externas y aviso de novedades en los clientes.

### Modified Capabilities
<!-- Ninguna: el proyecto no tenía specs. -->

## Impact

- **Servidor** (`app.py`, `desktop_api.py`, nuevo `sync_scheduler.py`, nuevo `spotify_account.py`): OAuth de Spotify con PKCE y token de renovación cifrado en disco, endpoints de playlists/biblioteca de Spotify, proxy de control de Spotify Connect, resolución y proxy de streams de SoundCloud, planificador con bloqueo para un solo proceso gunicorn, historial de sincronizaciones.
- **Mac** (`desktop/`): sección Spotify con reproducción y playlists, búsqueda/escucha de SoundCloud, avisos de novedades. El reproductor de Wave gana una fuente «remota» (Spotify Connect) además del audio local/servidor.
- **iOS**: ve las playlists actualizadas por la sincronización existente; el control de Spotify en iOS queda fuera de este cambio.
- Requisitos externos: Spotify Premium, añadir la URI de redirección del servidor en el panel de desarrollador de Spotify, `yt-dlp`/`scdl` en el servidor (ya usado).
