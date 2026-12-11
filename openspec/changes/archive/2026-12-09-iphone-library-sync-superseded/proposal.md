# Proposal

## Why

La música está repartida entre el Mac y el iPhone, y hoy solo se mueve a través de la nube del servidor Wave subiendo o bajando carpetas completas. Desde Wave para Mac no se ve qué hay en el iPhone ni se puede decidir qué carpeta va a dónde, en qué sentido ni en qué formato.

## What Changes

- Nueva sección **iPhone** en la barra lateral de Wave para Mac, que encuentra los iPhone con Wave abierto en la misma red Wi-Fi.
- Emparejamiento una sola vez con un código de 6 dígitos que muestra el iPhone; después la conexión es automática.
- Ver la biblioteca de Wave del iPhone (carpetas, canciones, tamaño, Me gusta) y, solo para consulta, la biblioteca de la app Música (canciones, álbumes y playlists).
- **Reglas de sincronización**: qué carpeta del Mac con qué carpeta del iPhone, en qué sentido (Mac → iPhone, iPhone → Mac o en ambos), cómo (solo añadir, o espejo con borrados confirmados), en qué formato hacia el iPhone (original, AAC 256 kbps o ALAC) y cuándo (a mano o al conectarse).
- Vista previa de cada sincronización antes de aplicarla: qué se copia, convierte, sustituye o borra y cuánto espacio necesita.
- Transporte directo por la red local; si el iPhone no está en la misma red, se puede usar la nube del servidor Wave ya existente.
- **App iOS**: nuevo modo «Sincronizar con Mac» que anuncia el iPhone en la red local, muestra el código de emparejamiento y sirve/recibe archivos de su biblioteca mientras está abierto.

## Capabilities

### New Capabilities
- `iphone-pairing`: descubrimiento en red local y emparejamiento seguro entre Wave para Mac y Wave para iPhone.
- `iphone-library-browsing`: consulta desde el Mac de la biblioteca de Wave del iPhone y, en solo lectura, de la app Música.
- `iphone-sync`: reglas de sincronización entre carpetas del Mac y del iPhone, vista previa, ejecución y conflictos.

### Modified Capabilities
<!-- Ninguna: el proyecto no tenía specs. -->

## Impact

- **macOS (`desktop/`)**: nuevos `device-client.cjs` (descubrimiento con `dns-sd`, peticiones firmadas) y `sync-engine.cjs` (plan, conversión con `afconvert`, aplicación); sección `ui/iphone.js`; IPC en `main.cjs`/`preload.cjs`; almacenamiento de claves con `safeStorage`.
- **iOS (`ios/Wave/`)**: nuevo `SyncServer.swift` (Network.framework `NWListener` + Bonjour `_wave-sync._tcp`), vista «Sincronizar con Mac», claves en Llavero; `Info.plist` añade `NSLocalNetworkUsageDescription` y `NSBonjourServices`. Requiere compilar e instalar desde Xcode en el iPhone.
- Reutiliza `LocalLibrary` de iOS (biblioteca en Application Support/WaveMusic) y `DeviceMusicLibrary` para la consulta de Música.
- Sin cambios en el servidor Wave.
