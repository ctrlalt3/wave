# Proposal

## Why

La pestaña Descargas solo acepta enlaces pegados y descarga a ciegas: no se puede buscar música en Beatport desde Wave, ni ver qué contiene una playlist, un chart o un lanzamiento antes de bajarlo, así que se descargan pistas repetidas o no deseadas.

## What Changes

- Descargas pasa a tener dos modos en la misma pantalla: **Buscar en Beatport** (campo de búsqueda con resultados de canciones, lanzamientos, charts y playlists) y **Pegar enlaces**.
- Al pegar o abrir una playlist, chart, lanzamiento, artista o sello se muestra una **vista previa**: lista de canciones con carátula, artista, mezcla, BPM, tono, género, duración y muestra de audio de Beatport.
- En la vista previa se eligen las canciones (todas por defecto, salvo las que ya existen en la carpeta de descargas, que se marcan como «Ya la tienes») y se descargan solo las elegidas.
- Vista previa también para playlists de SoundCloud y otras webs compatibles con yt-dlp (título, autor y duración; sin BPM ni tono).
- Cola de descargas con estado por canción (en cola, descargando, hecha, error) en lugar de un solo registro de texto.
- La sesión de Beatport reutiliza la cuenta ya configurada en beatportdl; no se guarda ninguna contraseña nueva en Wave.

## Capabilities

### New Capabilities
- `beatport-catalog`: buscar y explorar el catálogo de Beatport desde Wave con la cuenta del usuario.
- `download-preview`: ver el contenido de un enlace o resultado antes de descargar, elegir canciones y seguir su descarga una a una.

### Modified Capabilities
<!-- Ninguna: el proyecto no tenía specs. -->

## Impact

- `desktop/ui/harmonic.js` (sección Descargas) → se separa en `ui/downloads.js`; `ui/index.html`, `ui/harmonic.css`.
- Nuevo `desktop/beatport-client.cjs` en el proceso principal (API v4 de Beatport, renovación del token).
- `desktop/main.cjs`, `preload.cjs`: nuevos canales IPC y origen `wave-audio://preview/` para las muestras (la CSP no se amplía).
- `harmonic/bridge.py`: descarga por lista de canciones con progreso por canción y vista previa con `yt-dlp --flat-playlist -J`.
- Lee y renueva `beatportdl-credentials.json` (archivo compartido con beatportdl).
