# Spec Delta

## Purpose
Guardar en el servidor, desde la hoja de compartir de iOS, una canción o playlist de SoundCloud, Beatport o Spotify.

## ADDED Requirements

### Requirement: Wave en la hoja de compartir
iOS SHALL mostrar Wave en la hoja de compartir cuando se comparte una URL o un texto. La extensión MUST aceptar solo enlaces que `DownloadLink.normalize` admita; si no hay ninguno, MUST explicar qué enlaces se admiten y no enviar nada.

#### Scenario: Compartir desde Spotify
- **WHEN** el usuario comparte una canción de Spotify y elige Wave
- **THEN** ve el enlace, la carpeta de destino y el botón «Descargar en el servidor»

#### Scenario: Texto sin enlace admitido
- **WHEN** se comparte un texto sin URL de SoundCloud, Beatport o Spotify
- **THEN** la extensión muestra el mensaje de enlaces admitidos y solo permite cerrar

### Requirement: Envío al servidor
La extensión SHALL enviar `POST /api/download` con el enlace normalizado y la carpeta elegida, usando el servidor y el token de dispositivo compartidos con la app. MUST NOT enviar nada sin token.

#### Scenario: Servidor aceptado
- **WHEN** el servidor devuelve `job_id`
- **THEN** la extensión guarda el trabajo para la app, avisa y se cierra

#### Scenario: Sin servidor configurado
- **WHEN** no hay servidor o token compartidos
- **THEN** la extensión pide abrir Wave y configurar el servidor, y no envía nada

#### Scenario: Error del servidor
- **WHEN** el servidor responde con error o no hay red
- **THEN** la extensión muestra el error y permite reintentar o cancelar

### Requirement: Progreso en la app
Wave SHALL mostrar en Descargas los trabajos enviados desde la extensión y seguir su progreso como los pedidos desde la app.

#### Scenario: Abrir Wave tras compartir
- **WHEN** el usuario abre Descargas después de compartir
- **THEN** ve el trabajo con su estado y, al terminar, el resumen de canciones nuevas
