# Wave para macOS · 1.5

## Cambios en 1.5

- Nube común para iOS y Mac: subidas de carpetas conservando subcarpetas y descargas verificadas con SHA-256. Se omiten archivos idénticos.
- Me gusta compartidos para canciones del servidor y copias locales de la nube, con actualización cada 15 segundos y al volver a la app. Corazón en lista y reproductor; filtro Me gusta.
- Descubre con selector de carpeta, reproducción, posición, saltos de 10 segundos, Me gusta y descartar. «Enviar a…» mueve la canción del servidor a la carpeta elegida. Aviso durante 15 segundos, con cierre manual.
- Historial persistente de actualizaciones del servidor; deshacer durante 30 minutos desde cualquiera de las plataformas. Descargas locales con recuperación durante 30 minutos. Se rechaza deshacer si existen cambios posteriores.
- Preferencias de apariencia Sistema/Claro/Oscuro y colores de acento, además de los controles, onda, navegación y reproducción continua anteriores.

Selecciona una carpeta local y pulsa **Subir / actualizar carpeta en la nube**. La subida automática al añadir carpetas está pendiente de autorización del servidor de destino. En otro dispositivo pulsa **Descargar / actualizar** para guardar su copia. Las carpetas del servidor son las playlists compartidas; la selección personal de playlists de iOS y las playlists externas de Música/Spotify no se sincronizan como archivos.

Paquetes de prueba: `static/desktop-releases/1.5.0/Wave-1.5.0-arm64-mac.zip` y `Wave-1.5.0-x64-mac.zip`. Firma ad hoc; apertura en un Mac y notarización de Apple pendientes. La nube usa el almacenamiento del servidor Wave, sin proveedor externo adicional.

## Cambios en 1.4

- Navegación inmediata entre carpetas y canciones, sin animar el contenido ni la interfaz completa.
- Vista avanzada en columnas al iniciar. El explorador ocupa el espacio disponible y no duplica las canciones en una tabla inferior; la vista Lista sigue disponible.
- Arrastre de canciones dentro de la columna actual para guardar un orden personalizado. Casillas para seleccionar canciones y usar la bandeja o cambiar su visibilidad.
- Barra de ventana propia con minimizar, ampliar/restaurar y cerrar. La barra se puede arrastrar para mover la ventana.
- Carátulas incrustadas o archivos cover/folder JPG y PNG para música local; carátulas de la API para música del servidor. Imagen en explorador, reproductor y vista de canción.
- Almacenamientos externos en la barra lateral local: seleccionar un disco lee sus carpetas y canciones. Actualización de dispositivos manual y al volver a la app. Desconectar un disco puede requerir seleccionar otra biblioteca; los errores de acceso se muestran en pantalla.
- Flechas normales para navegar atrás y adelante, separadas de los controles del reproductor.

## Cambios en 1.3

- Historial de navegación entre bibliotecas, carpetas, vista normal/avanzada, listas/columnas y vista de canción. Atrás y adelante restauran filtros, orden y posición de desplazamiento sin pausar el audio.
- Gestos horizontales de trackpad, gestos táctiles, botones de navegación, botones laterales del ratón y atajos `⌘[` / `⌘]` o `Alt+←` / `Alt+→`. Los eventos nativos de swipe de macOS se gestionan cuando la configuración del trackpad los emite. Cada gesto recorre una entrada; los campos de texto y las regiones con desplazamiento horizontal conservan su interacción.
- Transiciones breves en navegación, filas al reordenar, controles, selección, carpetas, bandeja, avisos y reproductor. Los cambios por teclado se aplican directamente; la preferencia del sistema de reducir movimiento desactiva las animaciones.
- Spotify conserva su búsqueda y apertura externa anteriores. Las mejoras de reproducción de Spotify y la migración a iOS quedan fuera de esta versión.

## Cambios en 1.2

- La reproducción y su cola continúan al cambiar entre bibliotecas, Spotify y Ajustes, navegar por carpetas y minimizar la ventana. Actualizar una carpeta conserva la canción si sigue existiendo.
- Reproductor compacto con progreso, salto de posición, controles de transporte y acceso a la canción. El reproductor expandido añade volumen, aleatorio y repetición de cola. Los controles multimedia del sistema admiten reproducción, pausa, anterior, siguiente y búsqueda temporal.
- Vista de canción con forma de onda calculada desde el audio, clic para avanzar y cola de siguientes canciones. La onda se carga al abrir esta vista; admite archivos de hasta 32 MB y formatos decodificables por Electron. Si no está disponible, el audio y la barra de progreso siguen funcionando.
- Vista avanzada con filas compactas, metadatos de archivo, canciones ocultas y exploración de carpetas en listas o columnas. La vista y el volumen se recuerdan entre sesiones.
- Botones nativos de ventana ocultos en macOS.


Tres secciones con interfaz propia instalada en el Mac: **Servidor Wave**, **Música de este Mac** y **Spotify**. La sección del servidor consume la API de Wave; no carga ni incrusta su página web.

## Instalar

Los paquetes 1.4 están en `desktop/dist/`. Descarga el ZIP para tu arquitectura, descomprímelo y mueve **Wave.app** a **Aplicaciones**:

- `Wave-1.4.0-arm64-mac.zip`: Apple Silicon (M1 y posteriores).
- `Wave-1.4.0-x64-mac.zip`: Intel.

Estos paquetes se generan en Linux con firma local ad hoc para la app, sus ejecutables, permisos y recursos. No tienen firma Developer ID ni notarización de Apple. Se han probado las funciones con Electron en Linux; su apertura en macOS queda pendiente de comprobar. Si macOS bloquea la app, consulta [las instrucciones oficiales de Apple](https://support.apple.com/es-es/102445). Para distribución firmada, compila y firma desde un Mac con Apple Developer.

## Bibliotecas

- **Servidor Wave** (`⌘1`): carpetas, canciones y reproducción desde la API, con la misma interfaz y controles que la música local.
- **Música de este Mac** (`⌘2`): elige tu biblioteca; navega por carpetas y subcarpetas desde el explorador, las tarjetas o la ruta. «Todas las canciones» reúne toda la biblioteca.
- **Spotify** (`⌘3`): busca canciones en el catálogo, escúchalas con tu cuenta Premium y mira cuáles de tus playlists ya tienes (ver [Spotify](#spotify)). La búsqueda se ejecuta desde la conexión del Mac con un token temporal que entrega el servidor.
- **SoundCloud** (`⌘7`): busca y escucha en streaming a través del servidor (ver [SoundCloud](#soundcloud)).

### Elegir carpeta y lectura

«Elegir carpeta» abre siempre el selector de macOS, aunque haya una subida o descarga de la nube, un pegado o un análisis en curso. Si eliges otra carpeta mientras se lee la anterior, la lectura anterior se cancela y solo se muestra la nueva. Mientras se lee aparece el número de canciones encontradas y la reproducción continúa.

Si la carpeta no se puede abrir, Wave explica el motivo y mantiene la biblioteca anterior:

- **Permiso de macOS**: Ajustes del Sistema → Privacidad y seguridad → Archivos y carpetas (o Acceso total al disco) → activar Wave.
- **Disco desconectado o carpeta inexistente**: conecta el disco o elige otra carpeta.
- **Carpeta sin audio**: se muestra vacía con los formatos admitidos.

## SoundCloud

Necesita un servidor Wave con `yt-dlp` y `ffmpeg` instalados. Si el servidor exige token, [da de alta el Mac](#acceso-y-sincronización-con-el-servidor) primero.

1. Abre **SoundCloud** (`⌘7`), escribe una canción, un set o un artista y pulsa «Buscar».
2. Pulsa una canción para escucharla. La primera vez tarda unos segundos en empezar. Pulsar un artista abre su perfil en el navegador.
3. Pulsa un set para ver sus canciones, y «Escuchar el set» para reproducirlo entero.

Escuchar no añade nada a tu biblioteca. Las canciones que SoundCloud no deja reproducir completas aparecen como «No disponible»; si una falla mientras suena la cola, Wave pasa a la siguiente.

Para quedarte con un set, ábrelo y pulsa **Seguir en el servidor**. El servidor lo baja a una carpeta con su nombre y después añade las canciones nuevas.

Esas playlists se gestionan en **Descargas → Playlists ligadas**. En cada una puedes elegir cada cuánto se revisa (de 15 minutos a una semana), «Pausar», «Reanudar» o «Actualizar ahora». Wave avisa cuando llegan canciones nuevas o cuando una playlist lleva tres intentos fallidos. Si una canción desaparece de SoundCloud, tu archivo se queda y aparece en «Ya no está en la fuente».

## Spotify

Escuchar desde Wave necesita Spotify Premium y un dispositivo de Spotify abierto (la app del Mac o un altavoz), que es el que suena.

**Conectar el Mac** (una sola vez):

1. En developer.spotify.com → tu app → Settings, añade la Redirect URI `http://127.0.0.1:43821/callback`.
2. En Wave, abre **Spotify** (`⌘3`), pega el **Client ID** y pulsa «Guardar».
3. Pulsa «Conectar Spotify» y autoriza en el navegador.

Después elige el dispositivo en «Sonar en». «Mis playlists» muestra tus playlists; al pulsar una, suena.

**Ver qué canciones tienes.** «Ver canciones» (en una playlist o en «Canciones guardadas») marca cada canción como «En el servidor», «En este Mac», «Quizá en el servidor» o «Te falta». Las que no tienes llevan un botón «Buscar en Beatport».

Esto exige **conectar la cuenta también en el servidor**, aunque ya la tengas conectada en el Mac:

1. El servidor tiene que estar [configurado para Spotify](../README.md#spotify) y el Mac [dado de alta](#acceso-y-sincronización-con-el-servidor).
2. Pulsa «Ver canciones». La primera vez Wave te lo pide: pulsa **Conectar el servidor** y autoriza en el navegador.
3. Cuando la página diga «Spotify conectado», vuelve a Wave y pulsa «Reintentar».

## Descargas

**Descargas** (`⌘5`) tiene cuatro modos: **Buscar en Beatport**, **Pegar enlaces**, **Pasar a Beatport** y **Playlists ligadas** (ver [SoundCloud](#soundcloud)).

**Buscar.** Escribe un artista, canción, sello o chart, elige el tipo (canciones, lanzamientos, charts, artistas o sellos) y pulsa Enter. «Mis playlists» muestra las de tu cuenta. Si pegas un enlace en el buscador, se abre como enlace.

**Vista previa.** Al abrir un resultado, o al pegar enlaces y pulsar «Ver contenido», ves las canciones antes de descargar nada, con BPM, tono, género, duración y muestra de audio (SoundCloud y otras webs solo dan título, autor y duración). Puedes filtrar por texto, BPM y tono. Las que ya existen aparecen como «Ya la tienes» y no vienen marcadas. Si un enlace no se puede previsualizar, usa «Descargar sin ver».

**Cola.** «Descargar» baja solo las marcadas, una a una. Cada canción muestra En cola, Descargando, Hecha, Error (con el motivo) o Cancelada. Un fallo no detiene las demás. «Detener» para la canción en curso y las pendientes; las terminadas se conservan. Con «Analizar al terminar» marcado, los archivos nuevos pasan al Análisis armónico (necesita el motor DJ Harmonic).

**Sesión de Beatport.** Wave no pide tu contraseña: usa `beatportdl-credentials.json` de la carpeta de beatportdl (se cambia en «Herramientas, carpetas y registro»). Cuando el token caduca, Wave lo renueva y guarda el archivo con los mismos campos, así beatportdl sigue funcionando. Si no puede renovarlo, abre beatportdl, inicia sesión otra vez y pulsa «Reintentar».

Los cortes de red, los límites de Beatport y sus errores temporales se reintentan solos. Si aun así falla, el aviso dice el motivo y tiene un botón «Reintentar».

## Orden, vistas y canciones ocultas

La vista **Normal** muestra las canciones visibles. La vista **Avanzada** añade archivo/carpeta, formato y tamaño/fecha (local) o duración/reproducciones (servidor). También muestra las canciones ocultas para poder recuperarlas.

Selecciona «Personalizado», arrastra filas o usa las flechas para reordenar. El orden se guarda en la biblioteca actual. También puedes ordenar por nombre, archivo, carpeta y otros campos.

Pulsa el icono de ocultar o selecciona varias canciones y usa «Ocultar selección». Los archivos permanecen en disco. Para restaurarlos, cambia a Avanzada y usa el icono de mostrar o «Mostrar selección».

El orden y las canciones ocultas se guardan en `.wave-library.json`, dentro de la carpeta raíz de la biblioteca local o de `downloads/` en el servidor. No se renombra ni elimina el audio al ordenar u ocultar.

## Acceso y sincronización con el servidor

**Alta del Mac.** En el servidor ejecuta `python3 auth.py new-code`. En Ajustes → «Acceso a este servidor» escribe el código y pulsa «Dar de alta este Mac». El token se guarda cifrado con `safeStorage` y solo se envía a ese servidor. «Quitar acceso» lo olvida. La app exige `https://`, salvo en localhost y en la red local.

**Carpetas.** En Ajustes, marca las carpetas de primer nivel que quieres mantener al día y pulsa «Guardar carpetas». Sin ninguna marcada, no se sincroniza nada. La sincronización corre al abrir, al volver a la app, tras cada cambio y cada 60 segundos. «Sincronizar ahora» fuerza una pasada. El estado aparece en Ajustes y en la barra lateral.

**Qué se sincroniza.** Subidas (reanudables, sin repetir lo que el servidor ya tiene) y descargas verificadas con SHA-256 de las carpetas marcadas.

**Borrados con vista previa.** «Revisar borrados» muestra cuántos archivos y MB se borrarían en el Mac y en el servidor. Nada se borra hasta pulsar «Confirmar y borrar». En el Mac los archivos van a la papelera del sistema. Si el plan cambió desde la vista previa, se rechaza. Una copia local modificada nunca se borra.

**Papelera del servidor.** Lo borrado en el servidor queda 30 días en `.wave-trash/` y se puede restaurar. Ajustes del servidor: `WAVE_TRASH_DAYS` (ver el [README raíz](../README.md#variables-de-entorno)).

**Migración y reversión.** La migración del servidor (`python3 migrate_library.py --dry-run`) y cómo revertir están en el [README raíz](../README.md#migración-desde-la-versión-anterior). Para dejar de sincronizar en este Mac, desmarca todas las carpetas.

## Bandeja de copias y edición real de archivos

Selecciona canciones de tu Mac mediante las casillas y pulsa **Copiar a bandeja** (`⌘C`). Puedes seleccionar todas las canciones de la vista con `⌘A`.

- **Pegar en esta carpeta** (`⌘V`): copia las canciones de la bandeja a la carpeta abierta de tu biblioteca.
- **Elegir destino…**: abre el selector de carpetas del Mac y permite copiar a cualquier carpeta elegida.
- **Al pegar, se sobrescriben los archivos que tengan el mismo nombre**, editando la biblioteca actual. La bandeja permanece disponible para repetir la copia.
- Si una canción ya está en la carpeta de destino, se omite la copia de ese mismo archivo. Los errores se muestran por archivo; las copias correctas permanecen.

Los archivos se copian primero a un temporal de destino y después reemplazan el archivo final. La música local se sube al servidor al pulsar el botón de nube. La compatibilidad de reproducción depende del motor multimedia de Electron.

## Configuración

En **Ajustes** (`⌘,`) puedes cambiar la URL del servidor. El valor inicial es `https://tulopetas.duckdns.org/wave/`.

Las credenciales Spotify se guardan solo en `/home/ubuntu/services/wave/.env`, ignorado por Git y con permisos privados. `.env.example` contiene únicamente los nombres de variables. No empaquetes `.env` ni credenciales en la app.

Los endpoints nuevos se registran desde `desktop_api.py`:

- `GET/POST /api/desktop/state`: organización persistente de la biblioteca del servidor.
- `GET /api/spotify/status`: estado de configuración, sin secretos.
- `POST /api/spotify/search-token`: token de catálogo temporal, almacenado en caché, con limitación de solicitudes y respuesta `no-store`. No da acceso a recursos privados de usuarios de Spotify.

## Desarrollo y empaquetado

```sh
npm ci
npm test
python3 -m unittest discover -s test -p 'test_desktop_api.py'
npm start
```

Prueba de interfaz con carpetas temporales, API controlada y búsqueda Spotify simulada:

```sh
npm run test:smoke
```

En Linux sin pantalla:

```sh
xvfb-run -a node_modules/.bin/electron --no-sandbox test/smoke.cjs
```

La opción `--no-sandbox` se utiliza solo en esta prueba de Linux; la app distribuida conserva sandbox y aislamiento.

Generar ZIP para Apple Silicon e Intel desde Linux:

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:zip
```

Generar DMG y ZIP desde macOS:

```sh
npm run dist:mac
```

Los ZIP se crean con `ditto` en macOS y `zip -y` en Linux, conservando los enlaces simbólicos de los frameworks. En Linux necesitas el comando `zip`. Los resultados aparecen en `dist/` por defecto; `WAVE_RELEASE_DIR` permite cambiar la carpeta de salida del empaquetador.

## Firma local y apertura en macOS

El empaquetado ZIP requiere firmar y verificar los bundles antes de comprimirlos. En Linux, `scripts/sign-mac.cjs` usa `rcodesign` (Apple Codesign 0.29.0), descargado de la release oficial y comprobado con su SHA-256. Configura `WAVE_RCODESIGN` si está instalado en otra ruta. En macOS, electron-builder aplica firma ad hoc con los entitlements de Electron y el script valida con `codesign --verify --deep --strict`. Para distribuir con Developer ID, sustituye la identidad local y configura notarización.

`scripts/verify-mac.py` comprueba los hashes de las páginas de código, permisos, Info.plist, recursos y componentes anidados. No sustituye a Gatekeeper ni a la prueba de apertura en un Mac.

Si macOS bloquea esta build local después de instalarla en Aplicaciones, usa Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente. Si sigue indicando que esta app está dañada, y estás usando el paquete generado aquí, puedes retirar la marca de cuarentena únicamente de Wave:

```sh
xattr -dr com.apple.quarantine "/Applications/Wave.app"
```

Los paquetes finales con firma local se publican en `static/desktop-releases/1.4.0/`, junto a `SHA256SUMS.txt`.

## Sesión del agente (puente local)

Con `WAVE_AGENT_BRIDGE=1` Wave abre un socket Unix 0600 en `userData/agent.sock` (sin TCP); sin esa variable no hay socket ni ventana (apagado por defecto). El agente trabaja en una ventana propia (`show:false`, `focusable:false`, sin audio, partición `persist:wave-agent`, red bloqueada salvo `wave-audio`) y solo puede invocar los canales de `agent-channels.cjs`. El estado de la persona (ruta, selección, scroll) se lee con `person-state` y no se modifica. `mcp/agent-server.cjs` (`npm run mcp:agent`) lo expone como servidor MCP. Prueba: `npx electron test/agent-session.cjs`.
