# Spec Delta

## Purpose
Permite guardar en el servidor música de Beatport, y de Spotify a través de Beatport, pegando un enlace desde iOS.

## ADDED Requirements

### Requirement: Enlaces admitidos
iOS y el servidor SHALL admitir, además de SoundCloud, enlaces `https` de canción y playlist de `beatport.com`, `www.beatport.com` y `open.spotify.com`. El host MUST coincidir exactamente, sin usuario en la URL ni puerto distinto de 443. El servidor MUST construir la URL que usa a partir del tipo y el identificador extraídos, sin pasar el texto recibido a ningún proceso.

#### Scenario: Enlace de playlist propia de Beatport
- **WHEN** el usuario envía `https://www.beatport.com/library/playlists/123`
- **THEN** el servidor descarga `https://www.beatport.com/playlists/share/123`

#### Scenario: Host parecido
- **WHEN** el enlace es de `beatport.com.evil.com` u `open.spotify.com@evil.com`
- **THEN** se rechaza y no se inicia nada

#### Scenario: Tipo no admitido
- **WHEN** el enlace es de un artista, sello o álbum
- **THEN** la app explica qué enlaces se admiten y no inicia nada

### Requirement: Acceso autenticado
El servidor MUST exigir un dispositivo dado de alta para descargar de Beatport o Spotify, aunque `WAVE_AUTH_ENFORCE` no esté activo.

#### Scenario: Petición sin token
- **WHEN** llega un enlace de Beatport sin token de dispositivo
- **THEN** el servidor responde 401 y no inicia nada

### Requirement: Descarga de Beatport
El servidor SHALL descargar los enlaces de Beatport con `beatportdl` en la carpeta elegida, con las mismas reglas de destino, duplicados e indexado que SoundCloud.

#### Scenario: Playlist en una carpeta de sesión
- **WHEN** el usuario pega una playlist de Beatport y elige `sesion/Viernes`
- **THEN** las canciones quedan en esa carpeta, indexadas para sincronizar, y las que ya estaban se cuentan como repetidas

#### Scenario: Fallo parcial
- **WHEN** `beatportdl` descarga unas canciones y falla en otras
- **THEN** las descargadas se guardan y el estado informa de los fallos

### Requirement: beatportdl configurable
El servidor SHALL localizar `beatportdl` en la carpeta indicada por `BEATPORTDL_DIR`. Si falta el ejecutable, la configuración o la sesión, la descarga MUST terminar en error con un mensaje que diga qué falta, sin exponer credenciales ni tokens.

#### Scenario: beatportdl no instalado
- **WHEN** no hay ejecutable en `BEATPORTDL_DIR`
- **THEN** el trabajo termina en error indicando que falta `beatportdl` en el servidor

### Requirement: Spotify a través de Beatport
Para un enlace de Spotify, el servidor SHALL leer las canciones con la cuenta conectada o, si no puede, con la página pública; buscar cada una en Beatport; y descargar solo las coincidencias de puntuación 0,62 o superior.

#### Scenario: Playlist con coincidencias
- **WHEN** el usuario pega una playlist de Spotify
- **THEN** las canciones encontradas en Beatport se descargan en la carpeta elegida y la app muestra cuántas van del total

#### Scenario: Otro remix
- **WHEN** Beatport solo tiene un remix distinto del de Spotify
- **THEN** no se descarga y la canción aparece como sin coincidencia

#### Scenario: Otra palabra de versión
- **WHEN** Beatport solo tiene la canción con otra palabra de versión (`Live`, `Instrumental`, `Bass Boosted`, `Sped Up`…)
- **THEN** no se descarga de Beatport y se busca la grabación exacta en SoundCloud

#### Scenario: Otra duración en Beatport
- **WHEN** Beatport tiene la canción con una duración que difiere más de 5 s de la de Spotify (p. ej. la versión extendida) y la coincidencia es segura (puntuación 0,82 o superior)
- **THEN** se descarga la de Beatport y, además, la grabación exacta de SoundCloud si existe; si la coincidencia no es segura, no se descarga de Beatport

#### Scenario: Playlist pública sin cuenta conectada
- **WHEN** no hay cuenta de Spotify conectada y la página pública devuelve 100 canciones
- **THEN** el estado indica que la lista puede estar incompleta

### Requirement: Informe de canciones no descargadas
El estado del trabajo SHALL incluir el título y el motivo de cada canción sin coincidencia o fallida, y la app MUST mostrarlos al terminar. Un fallo en una canción MUST NOT detener las demás.

#### Scenario: Coincidencias incompletas
- **WHEN** 7 de 10 canciones se descargan y 3 no están en Beatport
- **THEN** la app muestra 7 canciones nuevas y la lista de las 3 que faltan

#### Scenario: Ninguna coincidencia
- **WHEN** ninguna canción está en Beatport
- **THEN** el trabajo termina sin canciones nuevas y muestra la lista completa
