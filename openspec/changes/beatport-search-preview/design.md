# Design

## Context

Hoy `harmonic/bridge.py download` lanza `beatportdl <url>` por enlace y detecta archivos nuevos comparando la carpeta antes y después. beatportdl guarda la sesión en `beatportdl-credentials.json` (`access_token`, `refresh_token`, `expires_in`, `issued_at`) dentro de su carpeta; la carpeta ya está en los ajustes de Wave. La interfaz tiene una CSP estricta (`media-src wave-audio:`, `img-src https: data:`, `connect-src 'none'`), por lo que la red debe hacerse en el proceso principal.

## Goals / Non-Goals

**Goals:** búsqueda y vista previa de Beatport con la cuenta existente, vista previa de SoundCloud/yt-dlp, selección de canciones y cola por canción.

**Non-Goals:** comprar canciones, gestionar la suscripción de Beatport, iniciar sesión con usuario y contraseña desde Wave, o reemplazar beatportdl como descargador.

## Decisions

1. **Cliente de Beatport en el proceso principal (`beatport-client.cjs`)** con `net.fetch` contra la API v4 (`https://api.beatport.com/v4/`): búsqueda en `catalog/search/`, detalles en `catalog/{tracks|releases|charts|playlists|artists|labels}/{id}/` y sus listas `/tracks/`. Los enlaces pegados se convierten a `{tipo, id}` con una expresión por tipo. Alternativa descartada: hacer scraping de beatport.com, más frágil y sin BPM/tono fiables.
2. **Token compartido con beatportdl.** Wave lee el archivo de credenciales; si `issued_at + expires_in` está a menos de 60 s, renueva con `refresh_token` y reescribe el archivo de forma atómica (temporal + rename) manteniendo los mismos campos, para que beatportdl siga funcionando. Si la renovación falla, Wave no pide la contraseña: indica renovar la sesión en beatportdl.
3. **Muestras por `wave-audio://preview/<trackId>`.** El proceso principal resuelve `sample_url` del track (solo hosts de muestras de Beatport) y hace proxy con soporte de `Range`. Así la CSP no cambia y el reproductor existente sirve igual.
4. **Vista previa SoundCloud/otras:** `yt-dlp --flat-playlist -J <url>` desde el puente Python, con límite de 500 entradas y 30 s.
5. **Descarga por canción.** La cola pasa URLs de canción (`https://www.beatport.com/track/<slug>/<id>` o la URL de cada entrada de yt-dlp) al puente una a una, que emite `item-start`/`item-done`/`item-error`. Para Beatport se mantiene beatportdl.
6. **«Ya la tienes»:** se normaliza `artistas - título (mezcla)` como hace la plantilla de beatportdl y se compara con los nombres de archivo de la carpeta de descargas; para yt-dlp se compara título normalizado. Es una heurística: nunca bloquea descargar.

## Risks / Trade-offs

- [La API v4 de Beatport cambia o limita peticiones] → caché de 10 min por consulta, reintento con espera y mensaje claro; las descargas por enlace siguen funcionando sin la API.
- [Escritura concurrente del archivo de credenciales con beatportdl] → renovar solo cuando no hay descarga de beatportdl en curso; escritura atómica.
- [La renovación necesita el `client_id` público de Beatport] → se obtiene igual que beatportdl (documentación pública de la API) y se guarda en caché; se verifica en la tarea 1.2.
- [Heurística de duplicados con falsos positivos] → el usuario puede marcar la canción igualmente.

## Open Questions

- Si la API devuelve playlists privadas del usuario (`my/playlists`) con este token: se ofrece si funciona y se omite si no, sin cambiar el resto.
