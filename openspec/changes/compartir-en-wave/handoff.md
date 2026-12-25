# Handoff — compartir-en-wave

## Hecho (1.1–3.2 y 4.1)
- `ios/Shared/DownloadLink.swift`: `DownloadLink` movido sin cambios de lógica desde `Wave/Downloads.swift`. Nuevos `first(in:)` (primera URL https admitida del texto, con NSDataDetector) y `job(_:code:)` (lectura de la respuesta de `POST /api/download`, antes en `WaveAPI.downloadJob`, que ahora delega) y `DownloadLink.Failure`.
- `ios/Shared/ShareInbox.swift`: `ShareDestinations`, `SharedJob`, `ShareInbox` (`share/destinations.json`, `share/jobs.json` en el contenedor del grupo; escritura atómica, `NSFileCoordinator` para add/take; `take()` vacía y descarta >2 h).
- `ios/WaveShare/ShareViewController.swift` (+ `Info.plist`/`WaveShare.entitlements` generados por xcodegen, `PrivacyInfo.xcprivacy` copia del widget): extrae el enlace (public.url / texto), lee destinos, servidor (`WaveWidgetBrowserStorage.serverURL()`) y token (`WaveKeychain`), hace el POST, guarda el trabajo, avisa y cierra a los 1,5 s. Errores con Reintentar; sin enlace admitido o sin servidor/token: mensaje y Cerrar.
- `ios/project.yml`: target `WaveShare` (`app.wave.music.ios.share`, 0.16.6/47, grupo + llavero compartido, ATS local, regla URL≤1 y texto), embebido en Wave. No compila `Shared/WavePlaybackIntent.swift` (AppIntents/WidgetKit no hacen falta en la hoja).
- App: `DownloadDestination.shared(...)`; `DownloadsView` publica destinos (`onChange(initial:)`) y adopta trabajos al aparecer y al volver a primer plano (`DownloadQueue.adoptShared`, estado `queued` + `follow`). `WaveHome` publica al arrancar y al pasar a segundo plano si ya hay índice.
- Tests nuevos `ShareToWaveTests` en `ios/WaveTests/DownloadsTests.swift`.

## Verificación
- `xcodegen generate` + build Wave para el iPhone (id 00008130-000E78493ED8001C, `-allowProvisioningUpdates`): BUILD SUCCEEDED; perfil del bundle nuevo creado sin errores; appex con grupo y llavero en la firma.
- WaveAgent (generic iOS, sin firma): BUILD SUCCEEDED.
- build-for-testing (iOS Simulator genérico, sin firma): TEST BUILD SUCCEEDED.
- Tests como Mac Catalyst (proyecto temporal en el scratchpad con `include` de `ios/project.yml`, shim CoreAudio, firma ad hoc por línea de comandos): `DownloadsTests` 11/11 y `ShareToWaveTests` 4/4 pasan.

## Sin verificar
- 4.2 (persona): compartir desde Spotify y Beatport en el iPhone; que Wave aparezca en la hoja, el texto real que manda cada app y que Descargas muestre el progreso.
- La extensión solo usa servidores HTTPS (lo que acepta `serverURL()`, igual que el widget) y necesita que la app haya publicado `browser/server.json` (se hace con la biblioteca local lista).
- No se recuerda en la app la carpeta elegida en la extensión.

## 5.1–5.3 (2026-12-20): carpetas del servidor y aviso
- `Shared/ShareInbox.swift`: `ShareDestinations.label` (la usa `DownloadDestination.label`) y `merged(folders:sessionFolders:)` (Descargas primero, resto ordenado, sin `sesion`; sesión con padres bajo la raíz); `ShareInbox.remove(job:)` y `announce()` (Darwin `app.wave.music.share.job`); `ShareServer.request` (servidor + token del grupo) y `DownloadStatus.fetch`. `DownloadStatus` pasa a `Shared/DownloadLink.swift`.
- Extensión: pide `api/folders` y `api/session` en paralelo (10 s) tras mostrar el formulario; guarda la carpeta como `last`; tras el POST no se cierra: sigue `api/status` cada 2 s (cortes de red no cuentan, límite `DownloadLink.timeout`), muestra «Guardada en …» + resumen o el error, y quita el trabajo del buzón.
- App: `DownloadQueue.shared`; `WaveHome` escucha la notificación Darwin, adopta al arrancar y al volver a primer plano, y pide permiso de avisos. Los trabajos compartidos usan `DownloadStatus.fetch` si la app está desconectada. Aviso local «Descarga terminada»/«La descarga falló»; delegado con `.banner, .sound`.
- Tests nuevos (sin ejecutar, a petición): unión/etiquetas y `remove(job:)`.

### Verificación
- Build Wave iPhone, WaveAgent y build-for-testing: SUCCEEDED. Tests no ejecutados.

### Sin verificar
- En el iPhone: carpetas reales, progreso en la hoja, aviso con la app en segundo plano/cerrada. Si la app ya adoptó el trabajo y la hoja sigue abierta, llegan los dos avisos (aceptado).
- Con la app cerrada del todo no hay aviso hasta que se abre (no hay push).
- La carpeta elegida en la hoja no se copia a la preferencia de Descargas de la app; la app vuelve a publicar su `last` al arrancar.
