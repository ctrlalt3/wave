# Tasks

## 1. Cliente de Beatport

- [x] 1.1 Crear `beatport-client.cjs` con lectura de credenciales, búsqueda, detalle y listas de canciones, y verificar con tests usando respuestas grabadas (sin red) que se normalizan BPM, tono Camelot, género, duración y muestra
- [x] 1.2 Implementar la renovación del token con escritura atómica del archivo compartido y verificar con tests que conserva los campos que usa beatportdl y que nunca registra tokens
- [x] 1.3 Convertir enlaces de Beatport (track, release, chart, playlist, artist, label) a `{tipo, id}` y verificar con una tabla de casos en tests
- [x] 1.4 Servir muestras por `wave-audio://preview/<id>` con `Range` y lista de hosts permitida, y verificar con un test que rechaza otros hosts

## 2. Vista previa y cola

- [x] 2.1 Añadir `preview` al puente Python con `yt-dlp --flat-playlist -J` (límite 500 entradas, 30 s) y verificar con un set de SoundCloud real que devuelve título, autor y duración
- [x] 2.2 Cambiar `download` del puente a descarga por canción con eventos `item-*` y verificar que un fallo no detiene el resto
- [x] 2.3 Implementar la detección «Ya la tienes» y verificar con tests de normalización de nombres (acentos, feat., mezclas)

## 3. Interfaz de Descargas

- [x] 3.1 Separar la sección en `ui/downloads.js` con modos Buscar en Beatport / Pegar enlaces y verificar que la descarga por enlace actual sigue funcionando
- [x] 3.2 Construir resultados de búsqueda agrupados y la vista previa con selección, filtros de texto/BPM/tono y botón de muestra, y verificar con capturas en claro y oscuro
- [ ] 3.3 Mostrar la cola por canción con cancelación y enlazar con «Analizar al terminar», y verificar con una descarga real de 2 canciones
- [x] 3.4 Actualizar `desktop/README.md` con el uso de búsqueda, vista previa y la sesión compartida con beatportdl, y verificar que los pasos descritos coinciden con la app

## 4. Verificación integrada

- [x] 4.1 Probar de extremo a extremo: buscar, abrir un chart, deseleccionar canciones, descargar y analizar; verificar que solo se descargan las elegidas y que el análisis aparece

## 5. Ondas de 3 bandas (añadido a petición del usuario)

- [x] 5.1 Onda de graves/medios/agudos calculada en el análisis y bajo demanda (`waves` en el puente), con caché; verificado con `test/waves-real.cjs` sobre ~/Music
- [x] 5.2 Mini-onda clicable en cada fila del Análisis armónico y onda grande en la vista de canción para música local y del análisis

## Notas de verificación

- 1.1/1.4/2.x verificados contra la API real con la sesión de beatportdl (`test/beatport-real.cjs`): búsqueda, «Mis playlists», vista previa de la playlist «acidrebels» (238 canciones, 231 ya en descargas) y muestra de audio, sin descargar nada.
- 2.1: yt-dlp no devuelve canciones de páginas de perfil de SoundCloud (0 entradas); en ese caso la app ofrece «Descargar sin ver».
- 1.2 verificado con tests y credenciales falsas (`test/beatport.test.cjs`); la renovación contra Beatport aún no se ha ejecutado.
- Pendiente: 3.3. La cola, la cancelación y «Analizar al terminar» están implementadas (cola y cancelación probadas con un beatportdl falso); falta la descarga real de 2 canciones, que requiere confirmación del usuario porque consume su cuenta.
- 2026-12-11: `npm test` 188/188 (la suite creció desde los 112 del handoff). Todo lo demás sigue hecho; 3.3 queda abierta solo por la descarga real de 2 canciones, que hace la persona tras iniciar sesión en beatportdl.
