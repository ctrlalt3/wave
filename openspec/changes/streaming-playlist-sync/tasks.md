# Tasks

## 1. Planificador de playlists en el servidor

- [x] 1.1 Crear `sync_scheduler.py` con bloqueo `fcntl`, intervalo por playlist, pausa, reintentos y `sync_history.json`, y verificar con tests en `tests/` que con 4 workers simulados cada refresco se ejecuta una vez
- [x] 1.2 Reutilizar `run_scdl_playlist` y marcar «Ya no está en la fuente» sin borrar archivos; verificar con un test de playlist que cambia entre dos refrescos
- [x] 1.3 Exponer `GET /api/sources/changes` y la configuración por playlist (`PATCH /api/sources/<carpeta>`), y verificar con tests de API
- [x] 1.4 Panel de playlists ligadas en Wave para Mac (fuente, último/próximo refresco, error, intervalo, pausar, refrescar ya) y aviso de novedades; verificar con la prueba de humo y un servidor de pruebas

## 2. SoundCloud en streaming

- [x] 2.1 Añadir búsqueda y proxy de streams con `yt-dlp` y caché en el servidor, y verificar con tests de rangos y de canción no disponible
- [x] 2.2 Sección SoundCloud en el Mac (buscar, escuchar canciones y sets en el reproductor, «Seguir en el servidor») y verificar que no se crean archivos al escuchar
- [x] 2.3 Documentar el uso en `README.md` y `desktop/README.md` y verificar que los pasos coinciden con la app

## 3. Cuenta y reproducción de Spotify

- [x] 3.1 Implementar OAuth PKCE, almacenamiento cifrado y desconexión en `spotify_account.py`, y verificar con tests que el token nunca aparece en respuestas ni registros
- [x] 3.2 Endpoints de playlists, canciones guardadas y caché de actualización (≤15 min), y verificar con respuestas grabadas de la API
- [x] 3.3 Proxy de Spotify Connect (dispositivos, reproducir, pausar, siguiente, anterior, posición, volumen, estado) con errores de Premium y sin dispositivo, y verificar con tests
- [x] 3.4 Fuente «remota» en el reproductor de Wave para Mac y sección Spotify con playlists, selector de dispositivo y conexión desde Ajustes; verificar con una cuenta Premium real
- [x] 3.5 Coincidencia de canciones con las bibliotecas (ISRC, artista + título, duración) y acción «Buscar en Beatport» para las que faltan; verificar con tests de normalización
- [ ] 3.6 Documentar el registro de la URI de redirección y los requisitos de Premium en el README del servidor y verificar la conexión siguiendo solo esos pasos

## 4. Verificación integrada

- [ ] 4.1 Prueba de extremo a extremo: añadir una canción a una playlist ligada de SoundCloud y a una de Spotify, y verificar que ambas aparecen en Wave para Mac en el plazo especificado con su aviso

## Notas

- 3.4 implementado con PKCE local (ver design.md, decisión 2): `spotify-connect.cjs` y `ui/spotify-remote.js`; interfaz verificada con `test/spotify-ui.cjs` (cuenta simulada). La reproducción real requiere el Client ID y la cuenta Premium del usuario.
- 3.1–3.3 hechas en el servidor (`spotify_account.py`); el Mac sigue usando la implementación local de 3.4.
- 2.2 y 3.5 (UI) verificadas con wave-debug y Flask con SoundCloud y Spotify simulados.
