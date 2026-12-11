# session-apps Specification

## Purpose

Sección Sesión en Mac e iOS con una parte local y otra del servidor.

## Requirements

### Requirement: Elegir y actualizar
La sección Sesión del Mac SHALL permitir elegir carpetas y, si ya están elegidas, actualizarlas.

#### Scenario: Primera vez
- **WHEN** el usuario elige `00sesion`
- **THEN** sus canciones se copian al servidor y se ven en Mac e iOS

### Requirement: Local y servidor
Ambas apps SHALL distinguir lo que está en el dispositivo (disponible sin conexión) de lo que está en el servidor.

#### Scenario: Sin conexión
- **WHEN** no hay conexión
- **THEN** se puede ver y reproducir la parte local

### Requirement: Revisar antes de bajar
El Mac SHALL mostrar las canciones nuevas del servidor y MUST NOT descargarlas hasta que el usuario las elija.

#### Scenario: Canción nueva desde el iPhone
- **WHEN** el iPhone añade una canción
- **THEN** el Mac la lista como nueva y la descarga al sincronizarla

### Requirement: Historial visible
Ambas apps SHALL mostrar qué canciones han llegado y cuáles se han ido, y SHALL permitir restaurar.

#### Scenario: Ver cambios
- **WHEN** el usuario abre el historial
- **THEN** ve las entradas y salidas ordenadas por fecha

### Requirement: Añadir y crear carpetas
Desde Mac e iOS SHALL poderse añadir canciones y carpetas a la sesión y crear carpetas.

#### Scenario: Carpeta desde iPhone
- **WHEN** el usuario crea una carpeta y añade canciones en iOS
- **THEN** aparecen en la parte del servidor del Mac
