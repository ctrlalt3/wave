# Spec Delta

## Purpose
Permite guardar música en el servidor pegando un enlace desde iOS, eligiendo en qué carpeta queda.

## ADDED Requirements

### Requirement: Descargar pegando una URL
iOS SHALL permitir pegar una URL de SoundCloud (canción o playlist), elegir una carpeta de destino, incluidas las subcarpetas de sesión, y descargarla en el servidor.

#### Scenario: Descarga a una subcarpeta
- **WHEN** el usuario pega una URL válida y elige `hard`
- **THEN** el servidor descarga la música en `hard` y la app muestra el progreso hasta terminar

#### Scenario: URL no admitida
- **WHEN** la URL no es de SoundCloud
- **THEN** la app explica que solo se admiten enlaces de SoundCloud y no inicia nada

#### Scenario: Fallo de descarga
- **WHEN** el servidor no puede completar la descarga
- **THEN** la app muestra el error y permite reintentar
