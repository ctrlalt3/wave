# Design

## Context

`spotify_beatport.run()` recorre la lista de Spotify y llama a `progress()` tras cada canción; `progress()` guarda el trabajo con `_save_job` en `.wave-jobs/<id>.json`, que es lo que devuelve `GET /api/status/<id>`. La app consulta cada 2 s (`DownloadQueue.follow`) y la extensión de compartir también.

## Goals / Non-Goals

**Goals:** ver todas las canciones con su estado mientras se descarga y al terminar, sin romper a los clientes que ya existen.

**Non-Goals:** progreso por canción en SoundCloud y Beatport, cambiar el orden de fuentes o el emparejado de versiones (`beatport_match.py`).

## Decisions

1. **Campo nuevo `songs`, en paralelo a `unmatched`.** Cada entrada: `title` (nombre en Spotify), `artist`, `state` y, si aplica, `source` y `reason`. Las claves vacías no se envían. `unmatched` se mantiene para las versiones antiguas de la app y para `sources.json`.
2. **Estados:** `queued` (para importar), `loading` (cargando), `done` (descargada), `repeated` (ya estaba: la playlist ligada ya la tenía o el archivo ya existía en la carpeta) y `missing` (no está, con `reason`). Si una canción trae dos archivos (Beatport con otra duración y la exacta de SoundCloud), cuenta como `done` con fuente Beatport.
3. **Fuente en vivo.** Al empezar una canción se guarda `loading` sin fuente; al intentar Beatport, SoundCloud o YouTube se guarda otra vez con esa fuente. Son hasta tres escrituras más por canción en un JSON de unos pocos KB; asumible frente a minutos de descarga.
4. **SoundCloud solo al final.** `run_scdl_playlist` no sabe la lista hasta que `scdl` termina. Al acabar, `songs` lleva los archivos nuevos (`done`, `soundcloud`) y los duplicados apartados (`repeated`). Los que `scdl` se salta por existir ya no aparecen: `scdl` no los nombra.
5. **iOS en la misma fila.** Un `DisclosureGroup` como el de «Faltan N canciones», que pasa a ser la lista completa cuando hay `songs`. Sin pantalla nueva: la fila ya tiene botones (Reintentar) que chocarían con un `NavigationLink`. La canción en curso se ve fuera del desplegable.
6. **Extensión de compartir:** solo una línea más con la canción en curso; la hoja no crece.

## Risks / Trade-offs

- Si el trabajo falla a mitad (`SetupError`), la última lista guardada tiene una canción en `loading`. En la app, con el trabajo fallido se sigue mostrando solo lo que falta, como hoy.
- Playlists muy largas (hasta 100 por la página pública, más con cuenta): el JSON crece linealmente; con 500 canciones son unos 60 KB cada 2 s. Aceptable en la red de casa; si molesta, se puede enviar solo cuando cambia.
