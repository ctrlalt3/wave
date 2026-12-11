# Spec Delta

## Purpose
Mantiene las carpetas de sesión del usuario iguales en el Mac, el servidor e iOS, sin riesgo de perder música.

## ADDED Requirements

### Requirement: Misma estructura en los tres sitios
El sistema SHALL replicar cada carpeta de sesión elegida en el Mac con las mismas subcarpetas y nombres de archivo en el servidor y en iOS. El usuario SHALL poder elegir más de una carpeta.

#### Scenario: Subcarpetas anidadas
- **WHEN** el Mac sincroniza una carpeta de sesión con `hard/vocal`
- **THEN** iOS muestra `hard` y dentro `vocal` con las mismas canciones

### Requirement: Añadir desde Mac e iOS
El sistema SHALL llevar a la copia común las canciones añadidas en la carpeta del Mac o importadas en una subcarpeta desde iOS, y SHALL entregarlas al otro dispositivo.

#### Scenario: Importar desde iPhone
- **WHEN** el usuario importa un archivo en `dark/vocal` desde iOS
- **THEN** el archivo aparece en `dark/vocal` del Mac tras sincronizar

#### Scenario: Mismo nombre, distinto contenido
- **WHEN** llegan dos archivos distintos con el mismo nombre a la misma subcarpeta
- **THEN** se conservan los dos

### Requirement: Borrados solo con confirmación
El sistema MUST NOT borrar archivos en otro dispositivo sin que el usuario confirme la lista. Lo borrado SHALL conservarse en una papelera durante 30 días.

#### Scenario: Borrado en el Mac
- **WHEN** el usuario borra una canción en el Mac
- **THEN** iOS la muestra como borrado pendiente y no la elimina hasta que confirme

### Requirement: Disco no disponible
Si la carpeta de sesión del Mac no está accesible, el sistema MUST pausar su sincronización y MUST NOT interpretarlo como borrado.

#### Scenario: Disco desconectado
- **WHEN** el disco que contiene la carpeta no está montado
- **THEN** Wave indica que está en pausa y no registra ningún borrado

### Requirement: Sin conexión por subcarpeta
iOS SHALL permitir elegir qué subcarpetas se guardan para escuchar sin conexión.

#### Scenario: Guardar una subcarpeta
- **WHEN** el usuario marca `schranz` como sin conexión
- **THEN** solo se descargan las canciones de `schranz` y sus subcarpetas
