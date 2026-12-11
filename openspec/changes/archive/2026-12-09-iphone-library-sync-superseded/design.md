# Design

## Context

- iOS guarda la biblioteca de Wave en `Application Support/WaveMusic` con un índice `LocalSong` (`ios/Wave/LocalLibrary.swift`), e importa copias propias. La app Música se consulta con MediaPlayer (`DeviceMusicLibrary.swift`); sus archivos no son accesibles como archivos y pueden tener DRM o estar solo en iCloud.
- Ya existe sincronización por nube con el servidor Wave (`cloud-client.cjs`, `CloudLibrary.swift`) por carpetas completas con SHA-256.
- iOS no permite a una app servir en segundo plano de forma indefinida: el servidor local solo vive con Wave abierto (y unos segundos al pasar a segundo plano).
- No hay forma soportada de leer archivos de otra app del iPhone desde el Mac por USB sin herramientas privadas; por eso la comunicación pasa por la propia app Wave.

## Goals / Non-Goals

**Goals:** ver y sincronizar la biblioteca de Wave del iPhone desde el Mac con reglas por carpeta, sentido, modo, formato y momento; consultar la biblioteca de Música.

**Non-Goals:** copiar canciones de la app Música (DRM y API de Apple), sincronizar por cable USB, sincronizar con el iPhone bloqueado o Wave cerrado, cifrar el contenido de audio en la red local, sincronizar playlists de Spotify.

## Decisions

1. **Servidor HTTP mínimo en iOS con Network.framework** (`NWListener`, Bonjour `_wave-sync._tcp`), activo solo en la vista «Sincronizar con Mac» y mientras la app está en primer plano. Alternativas descartadas: MultipeerConnectivity (no disponible en Electron), USB/AFC (requiere herramientas privadas y la app no expone sus archivos).
2. **Descubrimiento en el Mac con `dns-sd`** (incluido en macOS) desde el proceso principal, sin añadir dependencias npm.
3. **Emparejamiento:** el iPhone muestra un código de 6 dígitos; el Mac lo envía junto a una clave efímera X25519 y ambos derivan con HKDF un secreto de 32 bytes ligado al código. El secreto se guarda en Llavero (iOS) y con `safeStorage` (Mac). Cada petición posterior lleva HMAC-SHA256 del método, ruta, marca de tiempo (±60 s) y hash del cuerpo. El audio viaja sin cifrar por la red local (riesgo aceptado, ver abajo).
4. **API local versionada** (`/v1/info`, `/v1/library`, `/v1/music-library`, `/v1/files/<id>` con `Range`, `PUT /v1/files` a temporal + hash + `commit`, `DELETE` solo con token de confirmación generado al previsualizar).
5. **Motor de sincronización en el Mac** (`sync-engine.cjs`): construye un plan comparando rutas relativas, tamaño y SHA-256 frente al estado de la última sincronización (guardado por regla). El plan es el que se muestra como vista previa; aplicar es ejecutar exactamente ese plan.
6. **Conversión en el Mac con `afconvert`** (AAC 256 kbps `-d aac -b 256000`, ALAC `-d alac`) a una carpeta temporal antes de enviar; el formato del destino queda en el estado de la regla para no reconvertir. Hacia el Mac siempre se copia el original.
7. **Conflictos:** en reglas bidireccionales, si ambos lados cambiaron desde la última sincronización se guardan los dos con sufijo «(iPhone)»/«(Mac)».
8. **Nube como alternativa:** reutiliza los endpoints de nube existentes subiendo solo los archivos del plan a una carpeta de la regla; el iPhone los aplica con su descarga de nube actual.

## Risks / Trade-offs

- [Audio sin cifrar en la red local] → solo música, peticiones autenticadas con HMAC y servidor activo únicamente en la vista de sincronización; se puede añadir TLS con certificado fijado en una versión posterior.
- [iOS corta la conexión al bloquearse la pantalla] → la vista mantiene la pantalla encendida durante la sincronización (`isIdleTimerDisabled`) y las transferencias son reanudables por archivo.
- [Bibliotecas grandes y hashing lento] → caché de hashes por (ruta, tamaño, fecha) en ambos lados.
- [No se puede probar en el iPhone sin compilar con Xcode] → tests XCTest del protocolo y un simulador de dispositivo en Node para la parte del Mac; prueba final manual en el iPhone documentada en tareas.

## Migration Plan

Nueva funcionalidad aislada; sin migración. La app iOS anterior simplemente no aparece en la lista del Mac.
