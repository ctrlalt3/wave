# Proposal

## Why

Para guardar una canción que se está escuchando en Spotify, Beatport o SoundCloud hay que copiar el enlace, abrir Wave, ir a Descargas y pegarlo. Lo natural es pulsar «Compartir» en esa app y elegir Wave.

## What Changes

- Nueva extensión de compartir de iOS, «Wave», que aparece en la hoja de compartir con un enlace (o un texto que contiene uno) de SoundCloud, Beatport o Spotify.
- La extensión muestra el enlace, deja elegir la carpeta de destino (Biblioteca o Sesión) y lo manda al servidor con el mismo `POST /api/download` de la pantalla Descargas. El servidor descarga solo; la extensión se cierra en cuanto el servidor acepta el trabajo.
- Wave recoge los trabajos enviados desde la extensión y muestra su progreso en Descargas, igual que los pedidos desde la app.
- Fuera de alcance: abrir la app principal desde la extensión, enlaces de otras plataformas, cambios en el servidor o en el Mac.

## Capabilities

### New Capabilities
- `share-to-wave`: enviar al servidor, desde la hoja de compartir de iOS, un enlace de SoundCloud, Beatport o Spotify para que lo descargue en la carpeta elegida.

### Modified Capabilities

Ninguna. Reutiliza `external-link-downloads` (cambio `ios-descargas-beatport-spotify`) sin cambiar sus reglas.

## Impact

- iOS: target nuevo `WaveShare` en `ios/project.yml` (extensión, entitlements con el grupo `group.app.wave.music` y el llavero compartido `app.wave.music.shared`), `DownloadLink` pasa de `ios/Wave/Downloads.swift` a `ios/Shared/`, `DownloadsView`/`DownloadQueue` publican destinos y adoptan trabajos compartidos.
- Servidor: sin cambios.
- Firma: un bundle id nuevo, `app.wave.music.ios.share`.
