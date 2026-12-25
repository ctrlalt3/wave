# Tasks

No tocar el servidor ni `desktop/`. `Wave.xcodeproj` se regenera con `xcodegen`, nunca a mano.

## 1. Código compartido

- [x] 1.1 Mover `DownloadLink` de `ios/Wave/Downloads.swift` a `ios/Shared/DownloadLink.swift` (sin cambios de lógica) y añadir `DownloadLink.first(in text: String) -> String?` (primera URL https del texto, normalizada) · verify: compila Wave y los tests de `DownloadLink` siguen pasando
- [x] 1.2 `ios/Shared/ShareInbox.swift`: tipos `ShareDestinations {library, session: [{path,label}], last}` y `SharedJob {job, url, folder, date}`; leer/escribir `share/destinations.json` y añadir/tomar (`take()` vacía) `share/jobs.json` en `WaveWidgetStore.container`, escritura atómica; descartar trabajos de más de 2 h · verify: tests unitarios con raíz temporal

## 2. Extensión

- [x] 2.1 Target `WaveShare` en `ios/project.yml`: `app-extension`, sources `[WaveShare, Shared]`, bundle `app.wave.music.ios.share`, mismos MARKETING_VERSION/CURRENT_PROJECT_VERSION que Wave, `APPLICATION_EXTENSION_API_ONLY`, entitlements (grupo `group.app.wave.music` y `keychain-access-groups` compartido), Info con `com.apple.share-services`, `NSExtensionPrincipalClass` y regla de activación (web URL máx. 1 y texto), `NSAllowsLocalNetworking`; Wave la embebe como dependencia; `PrivacyInfo.xcprivacy` como la del widget · verify: `xcodegen` y build para el iPhone
- [x] 2.2 `ios/WaveShare/ShareViewController.swift` + vista SwiftUI según design (decisiones 2, 4, 5, 6): extraer enlace, cargar destinos, POST, guardar trabajo, avisar y `completeRequest`; errores con Reintentar/Cancelar · verify: build; textos revisados

## 3. App

- [x] 3.1 Publicar destinos: `DownloadsView` (al calcular opciones y al cambiar la carpeta) y el arranque de la app escriben `ShareDestinations` · verify: test de que las opciones se escriben con sus etiquetas
- [x] 3.2 `DownloadQueue` adopta `ShareInbox.take()` al aparecer Descargas y al volver a primer plano: crea el item en estado `queued` y lo sigue con `follow` · verify: test con un trabajo en el inbox

## 4. Verificación

- [x] 4.1 `xcodegen`, build del esquema Wave para el iPhone (id 00008130-000E78493ED8001C) y build-for-testing; tests nuevos ejecutados donde sea posible (ver handoff de 90df5abe para el truco de Mac Catalyst)
- [ ] 4.2 Prueba manual de la persona: compartir desde Spotify y Beatport → Wave → Descargar; abrir Wave → Descargas muestra el progreso

## 5. Prueba en el iPhone (2026-12-20): carpetas y aviso

La persona probó 4.2: la extensión solo ofrecía «Descargas» (la app publica destinos con `sync.folders`, que está vacío si no ha sincronizado conectada, y la app arranca desconectada) y no hubo aviso de que terminara ni de dónde se guardó.

- [x] 5.1 Carpetas desde el servidor: al cargar, la extensión pide con el token `GET api/folders` (biblioteca) y `GET api/session` (`{folders: [...]}`, carpetas de sesión) y las une a lo publicado. Biblioteca: «Descargas» primero y el resto ordenado, sin `sesion`. Sesión: cada carpeta bajo `sesion/` y sus padres por debajo de la raíz, con la etiqueta de `DownloadDestination.label`. Si falla la red, se queda lo publicado. Al enviar, guarda la carpeta elegida como `last` · verify: test de la unión y las etiquetas
- [x] 5.2 Progreso en la extensión: tras aceptar el trabajo no se cierra; consulta `GET api/status/<job>` cada 2 s y muestra el progreso; al terminar, «Guardada en <carpeta>» y el resumen (`DownloadStatus.summary`), o el error. Botón Cerrar siempre disponible («Puedes cerrar: Wave te avisará»). `DownloadStatus` pasa a `Shared/`
- [x] 5.3 Aviso en la app: `DownloadQueue` única para toda la app (`shared`), adopta trabajos al arrancar y al volver a primer plano desde `WaveHome`, y al instante si la extensión publica la notificación Darwin `app.wave.music.share.job` (la app puede estar viva en segundo plano con música). Al terminar o fallar un trabajo venido de compartir, notificación local «Descarga terminada» / «La descarga falló» con el resumen y la carpeta; también en primer plano (delegado con `.banner`). Permiso de notificaciones pedido una vez al arrancar si no está decidido · verify: build; texto revisado
