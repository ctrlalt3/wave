# session-library Specification

## Purpose

Gestiona en el servidor las canciones de la sesión sin duplicarlas y permite recuperarlas.

## Requirements

### Requirement: Índice por tipo de archivo
El servidor SHALL ofrecer un índice de sus canciones con el tipo de archivo, y SHALL permitir filtrar por tipo.

#### Scenario: Filtrar
- **WHEN** se pide el índice de tipo `flac`
- **THEN** solo aparecen archivos flac y el recuento por tipo

### Requirement: Sin duplicados
El servidor MUST NOT guardar dos veces el mismo contenido; una canción repetida SHALL apuntar al archivo existente.

#### Scenario: Canción que ya está
- **WHEN** se sube a la sesión una canción que ya existe en la biblioteca
- **THEN** no se transfiere de nuevo y no ocupa más espacio

### Requirement: Historial
El servidor SHALL registrar cada canción que entra o sale de la sesión con fecha, ruta y dispositivo.

#### Scenario: Borrado
- **WHEN** se borra una canción de la sesión
- **THEN** el historial muestra su salida con nombre y ruta

### Requirement: Restore
El sistema SHALL conservar contenido, nombre y ruta de lo que ha estado en la sesión, y SHALL poder restaurarlo sin sobrescribir.

#### Scenario: Restaurar
- **WHEN** el usuario restaura una salida del historial
- **THEN** la canción vuelve a su ruta
