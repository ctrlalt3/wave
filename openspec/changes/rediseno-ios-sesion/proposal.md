# Proposal

## Why

La app de iOS se ve genérica, cuesta orientarse y no permite trabajar con la carpeta de sesión que el usuario tiene en el Mac (`/Volumes/General/00sesion`). Sincronizar da sensación de que se puede perder la música.

## What Changes

- **BREAKING**: se elimina la sección Spotify de iOS. La del Mac no cambia.
- Pestañas de iOS: Mi iPhone, Servidor, Playlists, Sesión y Descargas. Ajustes pasa a un botón.
- Nuevo aspecto en iOS (color, tipografía y componentes propios) con la misma estructura de pantallas.
- Sesión: copia común en el servidor de las carpetas de sesión del Mac, con las mismas subcarpetas y nombres; se puede añadir desde Mac e iOS.
- Descargas: pegar una URL de SoundCloud, elegir la carpeta de destino y descargarla en el servidor.
- Protecciones: borrados solo con confirmación, papelera de 30 días y pausa si el disco de la carpeta no está montado.

## Capabilities

### New Capabilities
- `ios-navigation`: secciones principales de la app de iOS y acceso a Ajustes.
- `ios-appearance`: identidad visual de la app de iOS.
- `session-folders`: carpetas de sesión compartidas entre Mac, servidor e iOS.
- `url-downloads`: descarga en el servidor a partir de una URL pegada en iOS.

### Modified Capabilities
<!-- Ninguna: el proyecto aún no tiene specs principales. -->

## Impact

- iOS: `WaveApp.swift`, `AdaptiveLayout.swift`, `WaveNavigation.swift`, `WaveTheme.swift`, `SpotifyView.swift` (se borra), vistas nuevas de Sesión y Descargas, `project.yml`.
- Mac: motor de sync y UI para elegir carpetas de sesión.
- Servidor: subida a subcarpetas y descarga por URL a una carpeta elegida.
- Depende de `server-library-sync` (índice, subidas y sync ya implementados).
- Fuera de alcance: Beatport desde iOS, leer la base de datos de Rekordbox, cambiar el Spotify del Mac.
