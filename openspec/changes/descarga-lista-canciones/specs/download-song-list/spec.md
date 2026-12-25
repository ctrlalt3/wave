## ADDED Requirements

### Requirement: Song list in the job status
El estado de un trabajo de descarga de Spotify SHALL incluir `songs`, una entrada por canción de la lista, en su orden, con `title`, `artist`, `state` (`queued`, `loading`, `done`, `repeated` o `missing`) y `duration` en segundos cuando la fuente la da. Una entrada `loading` o `done` SHALL incluir `source` (`beatport`, `soundcloud` o `youtube`) cuando se conoce, y una `missing` MUST incluir `reason`. Los campos existentes (`total`, `done_count`, `unmatched`, `paths`, `files`, `new_count`, `skipped`, `partial`) MUST NOT cambiar.

#### Scenario: Playlist a mitad de descarga
- **WHEN** de una playlist de 50 canciones se han procesado 20 y la 21 se está bajando de Beatport
- **THEN** `songs` tiene 50 entradas: 20 en `done`, `repeated` o `missing`, la 21 en `loading` con `source` `beatport` y 29 en `queued`

#### Scenario: Canción que no está en ninguna fuente
- **WHEN** una canción no está en Beatport, SoundCloud ni YouTube
- **THEN** su entrada es `missing` con el mismo motivo que aparece en `unmatched`

#### Scenario: Playlist ligada que ya tenía canciones
- **WHEN** se actualiza una playlist ligada y 30 canciones ya se habían descargado antes
- **THEN** esas 30 aparecen como `repeated` y no se vuelven a descargar

#### Scenario: Cliente antiguo
- **WHEN** una versión anterior de la app consulta el estado
- **THEN** recibe los mismos campos de siempre y puede ignorar `songs`

### Requirement: Song list of a SoundCloud playlist
Al terminar la descarga de una playlist de SoundCloud, el estado SHALL incluir `songs` con los archivos nuevos (`done`, `source` `soundcloud`) y los duplicados apartados (`repeated`).

#### Scenario: Playlist de SoundCloud terminada
- **WHEN** `scdl` baja 5 archivos y 1 resulta duplicado de uno que ya estaba
- **THEN** `songs` tiene 4 entradas `done` y 1 `repeated`

### Requirement: Grouped song list on iPhone
Cuando el estado trae `songs`, la app SHALL mostrar en la descarga la canción en curso con su fuente y una lista desplegable agrupada en «Cargando», «Para importar», «No están» (con el motivo), «Descargadas» (con la fuente) y «Ya estaban», omitiendo los grupos vacíos. Sin `songs`, la app MUST mostrarse como hasta ahora (contador y canciones que faltan).

#### Scenario: Descarga en curso
- **WHEN** el servidor está bajando la canción 21 de 50
- **THEN** la fila muestra el contador, la canción 21 con «Beatport» y un desplegable con las 50 canciones agrupadas

#### Scenario: Servidor sin la lista
- **WHEN** el servidor no envía `songs`
- **THEN** la fila muestra el contador y, al terminar, «Faltan N canciones», como antes

### Requirement: Playlist duration
La cabecera de la lista en la app SHALL mostrar la duración total de las canciones que traen `duration`, en horas y minutos («2 h 35 min», «2 h») o solo minutos si no llega a una hora («48 min»), y cada fila SHALL mostrar su duración como «m:ss». Si ninguna canción trae duración, la cabecera MUST omitirla.

#### Scenario: Playlist de más de una hora
- **WHEN** las 50 canciones de una playlist de Spotify suman 9300 segundos y faltan 3
- **THEN** la cabecera dice «50 canciones · 2 h 35 min · faltan 3»

#### Scenario: Playlist de SoundCloud
- **WHEN** las canciones no traen duración
- **THEN** la cabecera dice solo el número de canciones (y las que faltan)

### Requirement: Missing songs in a followed playlist folder
Al actualizar una playlist de Spotify seguida, cada entrada de `unmatched` SHALL incluir `after`: la ruta del archivo de la carpeta que la precede en la lista de Spotify. Se omite si ninguna canción anterior está en la carpeta. La vista de la carpeta en la app SHALL mostrar esas canciones, que no se pueden reproducir, con la marca «Falta» y el motivo. Con el orden personalizado van justo detrás de su `after`: al principio si no tienen, y al final si ese archivo no se ve. Con otro orden van al final. Los filtros distintos de «Todas» MUST ocultarlas.

#### Scenario: Carpeta de una playlist con huecos
- **WHEN** la playlist es «Uno, Dos, Tres» y «Dos» no se encontró
- **THEN** la carpeta muestra «Uno», «Dos» con «Falta · <motivo>» y «Tres», y la cabecera dice «2 canciones · faltan 1»

#### Scenario: Ordenada por nombre
- **WHEN** el usuario ordena la carpeta por nombre
- **THEN** las que faltan aparecen después de las canciones descargadas

#### Scenario: Reordenar a mano
- **WHEN** el usuario mueve canciones en el modo edición
- **THEN** las que faltan no se pueden mover y el orden que se guarda solo contiene archivos

### Requirement: Current song in the share sheet
La extensión de compartir SHALL mostrar, debajo del contador, la canción que se está cargando y su fuente cuando el estado la trae.

#### Scenario: Seguir la descarga desde la hoja
- **WHEN** la hoja de compartir sigue un trabajo y el servidor baja una canción de SoundCloud
- **THEN** bajo «Descargando en el servidor: N de M…» aparece el título y «SoundCloud»
