# Design

## Context

- `POST /api/download {url, folder}` devuelve `job_id` en segundos; el servidor descarga después y `GET /api/status/<id>` da el progreso (`ios/Wave/Downloads.swift`).
- El widget ya habla con el servidor fuera de la app: la app escribe la URL del servidor en el grupo (`WaveWidgetBrowserStorage`, `browser/server.json`, `ios/Shared/WaveWidgetBrowser.swift`) y el token está en el llavero compartido (`WaveKeychain.token(host:)`, grupo `app.wave.music.shared`, `ios/Shared/WaveServer.swift`).
- `DownloadLink.normalize` valida el enlace con las mismas reglas que el servidor.

## Decisions

1. **La extensión pide la descarga ella misma.** Una extensión no puede abrir la app de forma fiable y el trabajo es corto (un POST). Así funciona aunque Wave esté cerrada. El interruptor «Conectado» de la app no se aplica: compartir ya es una acción explícita.
2. **Servidor y token, como el widget.** Servidor de `WaveWidgetBrowserStorage.serverURL()`, token de `WaveKeychain.token(host:)`. Sin servidor o sin token: mensaje «Abre Wave y configura el servidor en Ajustes.» y botón Cerrar.
3. **Destinos publicados por la app.** `DownloadsView` (y el arranque de la app cuando ya hay índice) escribe en el contenedor del grupo `share/destinations.json`: `{library: [String], session: [String], last: String}` con `DownloadDestination.options` y la carpeta recordada. La extensión lo lee; si no existe, solo ofrece «Descargas». Las etiquetas de sesión usan el mismo formato que `DownloadDestination.label`, calculado en la app y guardado como pares `{path, label}`.
4. **Extraer el enlace.** Se acepta `public.url` o `public.plain-text`; del texto se toma la primera URL `https` (NSDataDetector). Se valida con `DownloadLink.normalize`, que pasa a `ios/Shared/DownloadLink.swift`.
5. **Traspaso del trabajo.** Aceptado el POST, la extensión añade `{job, url, folder, date}` a `share/jobs.json` (escritura atómica) y se cierra tras un aviso breve («Enviada al servidor. Verás el progreso en Descargas.»). `DownloadQueue` lee y vacía ese archivo al abrir Descargas y al volver a primer plano, y sigue cada trabajo con el `follow` actual. Trabajos de más de 2 h se descartan.
6. **Interfaz.** SwiftUI en un `UIHostingController` como clase principal. Fondo negro, estilo de Wave. Textos: título «Guardar en Wave», el enlace en una línea, selector «Guardar en», botón «Descargar en el servidor», Cancelar.
7. **ATS.** La extensión hereda `NSAllowsLocalNetworking` para servidores en la red local, como la app.

## Risks / Trade-offs

- Un perfil de firma nuevo (`app.wave.music.ios.share`): se crea con `-allowProvisioningUpdates`.
- Si la app nunca abrió Descargas tras instalar, no hay destinos publicados: se publica también al arrancar.
