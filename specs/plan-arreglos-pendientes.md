# Arreglos pendientes (diagnosticados, sin aplicar)

Diagnóstico hecho el 2026-12-11 leyendo el código. No se cambió nada: los permisos de escritura y Bash fallaban en esa sesión.

## 1. iOS: canciones descargadas no suenan sin servidor
- Causa: `ServerFolderView` (`ios/Wave/WaveApp.swift` ~390 y ~406), `PlaybackHistory.swift:114` y `DiscoverView.swift:84` y `:424` construyen siempre `PlaybackSong.server(...)`. `LocalLibrary` guarda `cloudServer`/`cloudPath` de cada descarga, pero no se consulta al reproducir.
- Arreglo: `LocalLibrary.playable(server:api:)` devuelve la copia local si coinciden `cloudServer` + `cloudPath` y el archivo existe; si no, `PlaybackSong.server`. Usarlo en esos tres sitios.
- Verificar: compilar con xcodebuild y ejecutar los tests iOS. Probar en el iPhone con el servidor apagado.

## 2. Antes de activar `WAVE_AUTH_ENFORCE=1`
- Widget iOS: `WaveKeychain` (`ios/Shared/WaveServer.swift`) guarda el token sin grupo de acceso y los entitlements no declaran `keychain-access-groups` (el App Group `group.app.wave.music` sí existe).
  - Añadir `keychain-access-groups: [$(AppIdentifierPrefix)app.wave.music.shared]` a `Wave` y `WaveWidgets` en `ios/project.yml`.
  - Añadir `WaveKeychain.migrateToSharedGroup(host:)` y llamarlo desde `WaveAPI.swift:78`.
  - Regenerar con xcodegen y compilar.
- Desktop: aviso visible cuando el servidor va por http en la red local (lo pide el diseño). Sin localizar aún.
- `app-staging.py` conserva los fallos de seguridad: no servirlo.
- Los atajos de Siri tendrán que mandar el token en `X-Remote-Token`.

## 3. beatport-search-preview
- 1.2 y 3.4 hechas. 3.3 implementada; falta la prueba real de 2 descargas, que necesita volver a iniciar sesión en beatportdl. Repetir `npm test` en `desktop/`.

## 4. Buzón
- No se llegó a comprobar si llegó la última sugerencia enviada desde iOS. El servidor la guarda en `relay-buzon.json` (`relay_api.py`) y los errores en `relay.json` (`cloud_api.py`), dentro de su carpeta cloud. Astral la recoge cada 5 min.

## Decisiones tomadas
- Sync de biblioteca: el servidor hace de centro (`server-library-sync`); el plan P2P archivado no se implementa.
- Tras esto: fase 1 de `streaming-playlist-sync`.

## Solo con la persona
Desplegar `app.py` y activar `WAVE_AUTH_ENFORCE=1`; instalar en el iPhone o sustituir la app de Aplicaciones; iniciar sesión en beatportdl; cambiar contraseñas de la base de datos y de Grafana.
