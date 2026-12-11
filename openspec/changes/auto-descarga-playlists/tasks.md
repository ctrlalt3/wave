# Tasks

## 1. Respaldo en SoundCloud

- [x] 1.1 Crear `soundcloud_match.py` (búsqueda y criterio estricto, design.md decisiones 4 y 5) y verificar con tests sin red: aceptado, remix no pedido, versión sped up/live, otro artista, vista previa, duración fuera de ±5 s y sin duración
- [x] 1.2 Añadir la duración a las canciones leídas en `spotify_beatport.py` (cuenta y página pública) y verificar con tests de ambas lecturas; comprobar con un enlace público real que la página la incluye
- [x] 1.3 Usar el respaldo en `spotify_beatport.run` cuando Beatport no tiene la canción o falla su descarga, y verificar en `tests/test_spotify_beatport.py` los casos Beatport, SoundCloud, ninguno y `SetupError`
- [x] 1.4 Documentar el respaldo en `README.md` («Descargas de Beatport y Spotify») y verificar que coincide con la spec `soundcloud-fallback`

## 2. Refresco de playlists de Spotify en el servidor

- [x] 2.1 Hacer que `spotify_beatport.run` salte las canciones ya descargadas y devuelva `done`, `unmatched` y `removed`, y verificar con tests: segunda pasada solo baja lo nuevo, archivo borrado no vuelve, lectura parcial no marca nada
- [x] 2.2 Despachar por servicio en `refresh_source` y `_start_sync`, registrar con `_finish_sync` y guardar el estado del trabajo con `_save_job`; verificar en `tests/test_sync_scheduler.py` que el programador refresca una fuente de Spotify, respeta pausa y reintentos, y que `/api/sources/changes` informa de las nuevas
- [x] 2.3 Admitir playlists de Spotify en `POST /api/sources` y `/api/playlist/sync` exigiendo dispositivo, exponer `unmatched` en `_source_state`, y verificar con tests el 401 y los enlaces rechazados

## 3. Alta automática desde el flujo de descarga

- [x] 3.1 Obtener el nombre de la playlist (Spotify y set de SoundCloud) y verificar con tests con respuestas simuladas, incluido el fallo al leerlo (error claro, sin crear carpeta)
- [x] 3.2 En `POST /api/download`, ligar la playlist cuando la carpeta es vacía o `Descargas`, y verificar en `tests/test_link_downloads.py` y `tests/test_download_folder.py`: carpeta con el nombre, enlace repetido, nombre ocupado, carpeta concreta sin ligar y canción suelta
- [x] 3.3 Documentar en `README.md` y `ios/README.md` cómo ligar una playlist y verificar los pasos con `curl` contra el servidor local

## 4. Playlists ligadas en el Mac

- [x] 4.1 Mostrar en `desktop/ui/linked.js` las canciones no encontradas y actualizar los textos de `index.html` y `linked.js` que solo mencionan SoundCloud (skills `impeccable` y `humanizer`); verificar con wave-debug y backend Flask con una fuente de Spotify simulada, y `npm test`

## 5. Etiqueta Audio Fidelity

- [x] 5.1 Añadir la etiqueta en Mac a la tabla (`app.js`), columnas y cola (`player.js`) y Sesión (`session.js`), con estilo claro y oscuro (skill `impeccable`); verificar con wave-debug con archivos `.wav`, `.FLAC` y `.mp3`, y `npm test`
- [ ] 5.2 Añadir la etiqueta a `TrackRow` en `ios/Wave/LibraryComponents.swift`, incluida en la lectura de VoiceOver; verificar compilando y mirándola en el iPhone 15 Pro físico, también con texto de accesibilidad

## 6. Verificación integrada

- [x] 6.1 Ejecutar `python3 -m unittest discover tests -v` y `npm test` en `desktop/` sin fallos
- [ ] 6.2 Con cuentas reales y permiso del usuario: ligar una playlist de Spotify y un set de SoundCloud, añadir una canción a cada uno (una que no esté en Beatport), pulsar «Actualizar ahora» y comprobar que aparecen en su carpeta

## 7. «Actualizar ahora» en todos los clientes

- [x] 7.1 iOS: sección «Playlists ligadas» en Descargas con «Actualizar ahora», estado, error del servidor y canciones sin descargar; verificar compilando app y tests
- [x] 7.2 Web: dar de alta el navegador con un código cuando el servidor exige dispositivo (Spotify); verificar con `desktop/test/web-sync.test.cjs`
- [ ] 7.3 Probar la sección en el iPhone 15 Pro físico y el alta de la web contra el servidor desplegado

## 8. Último respaldo en YouTube

- [x] 8.1 Bajar de YouTube (`youtube_match.py`) lo que no den Beatport ni SoundCloud; verificar con test sin red. spotdl se descartó: el servidor tiene bloqueados sus accesos
- [ ] 8.2 Desplegar y actualizar una playlist real
