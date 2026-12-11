# Design

## Context

- El servidor Flask (`app.py`) ya guarda en `sources.json` qué carpeta sigue qué playlist de SoundCloud. `run_scdl_playlist` descarga lo nuevo evitando duplicados, pero solo con `POST /api/playlist/sync` manual. En producción corre con gunicorn y varios workers.
- Spotify usa solo credenciales de cliente (`desktop_api.py`): sirven para el catálogo público, pero no para reproducir ni para leer las playlists del usuario.
- Wave para Mac es Electron sin Widevine, así que no puede reproducir audio de Spotify por sí mismo con el SDK web.

## Goals / Non-Goals

**Goals:** controlar la reproducción de Spotify desde Wave, ver tus playlists de Spotify al día, escuchar SoundCloud en streaming vía servidor y actualizar playlists ligadas de forma automática.

**Non-Goals:**
- Descargar o convertir audio de Spotify. Su contenido está protegido y sus condiciones lo prohíben, así que las canciones que faltan se resuelven comprándolas, por ejemplo en Beatport.
- Reproducir Spotify sin Premium.
- Control de Spotify desde la app iOS.
- Borrar canciones automáticamente cuando desaparecen de la fuente.

## Decisions

1. **Spotify Connect como reproductor remoto** (`/v1/me/player/*` de la Web API). Wave envía las órdenes a través del servidor y consulta el estado cada segundo mientras suena. Alternativa considerada: el Web Playback SDK dentro de Wave. Necesita una build de Electron con Widevine (castlabs ECS) y firma VMP, mucho más pesada de mantener, así que queda como posible mejora.
2. **(Implementado) OAuth Authorization Code con PKCE en la app del Mac**, no en el servidor: es el flujo para apps de escritorio, no necesita secreto ni desplegar el servidor; la sesión se cifra con safeStorage (llavero de macOS). El usuario registra la Redirect URI `http://127.0.0.1:43821/callback` y pega su Client ID una vez. Texto original: **OAuth Authorization Code con PKCE en el servidor.** Redirección a `<servidor>/api/spotify/callback` con alcances `user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative user-library-read user-read-private`. El token de renovación se cifra en disco con una clave de `.env` (permisos 600) y nunca llega a los clientes. Los clientes solo reciben el estado y los resultados.
3. **Planificador en el servidor** (`sync_scheduler.py`) en un hilo que solo arranca el worker que obtiene un `fcntl.flock` sobre `scheduler.lock`. Así se ejecuta una sola vez con N workers y sin dependencias nuevas. Alternativa: un temporizador systemd, que funcionaría pero depende del despliegue. El historial se guarda en `sync_history.json` (últimas 500 entradas) y los reintentos esperan 15 min, 1 h y 6 h.
4. **Coincidencia de canciones de Spotify con tus bibliotecas** por ISRC cuando el archivo lo tiene en sus etiquetas, y si no por artista + título normalizados (misma normalización que `_normalize_track_name`). Los resultados se guardan en caché por playlist.
5. **SoundCloud en streaming:** `GET /api/soundcloud/search` y `GET /api/soundcloud/stream/<id>`. El servidor resuelve la URL de audio con `yt-dlp -g` (caché de 20 min) y la sirve como proxy con `Range`. En el Mac entra por el protocolo `wave-audio://server/...` que ya existe, así que la CSP no cambia.
6. **Avisos de novedades:** `GET /api/sources/changes?since=` consultado cada 60 s por los clientes (ya hay sondeo de Me gusta) en lugar de WebSockets, para no tocar el despliegue de nginx.

## Risks / Trade-offs

- [Spotify exige registrar la URI de redirección y, en modo desarrollo, añadir el usuario a la app] → el README del servidor lo explica paso a paso y la pantalla de conexión muestra el error de Spotify tal cual.
- [Cambios en SoundCloud rompen la resolución de streams] → `yt-dlp` se actualiza en el servidor; si falla, la canción se marca como no disponible y no bloquea la cola.
- [Coincidencias falsas por título] → se priorizan ISRC y duración (±3 s); en caso de duda se marca «posible» en vez de «la tienes».
- [Carga del servidor por sondeos] → estado de Spotify solo mientras suena; novedades cada 60 s con respuesta vacía casi siempre.
