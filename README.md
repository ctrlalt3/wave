# 🎵 Wave

Reproductor y gestor de música personal con backend propio, apps nativas de iOS/macOS y cliente web. Incluye descarga desde SoundCloud (`scdl`) y sincronización en la nube entre dispositivos.

## Estructura del repo

```
wave/
├── app.py              ← Backend Flask (API, descargas, nube)
├── cloud_api.py         ← Endpoints de sincronización en la nube
├── desktop_api.py        ← Endpoints usados por la app de macOS
├── requirements.txt
├── static/               ← Frontend web (reproductor, descargador)
├── ios/                  ← App nativa iOS/iPadOS (SwiftUI) — versión actual: 0.12.0
├── desktop/              ← App nativa macOS (Electron) — versión actual: 1.5
├── tests/
└── downloads/            ← Se crea automáticamente (ignorado por git)
```

Este repo unifica las tres plataformas (iOS, macOS, Web). `main` siempre contiene la versión actual de cada una.

## Versionado de iOS

Cada versión histórica de la app iOS se conserva como rama independiente (snapshot completo de `ios/` en esa versión), en vez de carpetas o zips sueltos. `main` siempre tiene la versión actual (0.12.0).

## Instalación — Backend / Web

Además de Python necesitas `ffmpeg` instalado en el sistema (`sudo apt install ffmpeg` en Ubuntu, `brew install ffmpeg` en macOS). `yt-dlp` y `scdl` se instalan con `requirements.txt`.

```bash
pip install -r requirements.txt
python app.py
```

`yt-dlp` tiene que estar en el mismo Python que ejecuta el servidor. Si SoundCloud deja de funcionar, actualízalo (`pip install -U yt-dlp`) y reinicia.

Abre tu navegador en: **http://localhost:5002**

### Producción (opcional)

```bash
pip install gunicorn
gunicorn -w 4 -b 0.0.0.0:5002 app:app
```

O con nginx como proxy inverso apuntando al puerto 5002.

### Acceso por dispositivo

Cada Mac o iPhone necesita un token propio. Despliega en este orden para no dejar fuera a nadie:

1. Actualiza el servidor sin activar la autenticación (`WAVE_AUTH_ENFORCE` sin definir). Los clientes antiguos siguen funcionando y `/api/health` cuenta sus peticiones en `legacy_requests`.
2. Actualiza Wave en el Mac y en el iPhone.
3. Genera un código por dispositivo (vale 10 minutos y un solo uso):

   ```bash
   python3 auth.py new-code
   ```

   Si el servicio define `WAVE_AUTH_DB` o `WAVE_BASE_DIR`, ejecútalo con `WAVE_AUTH_DB` apuntando a la misma base que usa el servidor.

   Escríbelo en el Mac en Ajustes → «Acceso a este servidor», y en el iPhone en Ajustes → «Servidor Wave». Desde un dispositivo ya dado de alta también se puede pedir con `POST /api/auth/codes`.
4. Espera a que dejen de aparecer líneas `legacy_client` en el log (`journalctl -u wave | grep legacy_client`). El contador `legacy_requests` es de cada worker y se pone a cero al reiniciar, así que el log es más fiable. Después abre el servicio systemd de Wave (ajusta el nombre si no es `wave`):

   ```bash
   sudo systemctl edit wave
   ```

   Añade esto, guarda y reinicia con `sudo systemctl restart wave`:

   ```ini
   [Service]
   Environment=WAVE_AUTH_ENFORCE=1
   ```

5. Comprueba que `/api/health` devuelve `"enforce": true` y que las dos apps reproducen y ven la nube.

La secuencia completa, con un cliente sin token y otro dado de alta, se prueba contra un servidor temporal con `python3 -m unittest tests.test_e2e_sync`.

Notas:
- nginx no debe servir `/music/` directamente desde disco: esas peticiones se saltarían el token. Pásalas por Flask.
- Los atajos de Siri de `/api/remote/play` deben mandar el token en la cabecera `X-Remote-Token`.
- Los orígenes web permitidos por CORS se listan en `WAVE_CORS_ORIGINS` (vacío por defecto).
- Para revocar un dispositivo: `GET /api/auth/devices` y `DELETE /api/auth/devices/<id>`.
- Sirve la app con HTTPS (nginx + certificado). Las apps solo aceptan `http://` en localhost o red local.
- `app-staging.py` no tiene estos arreglos: no lo sirvas.
- Un dispositivo nuevo se da de alta igual: genera un código y escríbelo en sus Ajustes. El token se muestra una sola vez y cada app lo guarda en su almacén seguro (Keychain en iOS, `safeStorage` en el Mac).
- `/api/auth/*` y `/api/sync/*` exigen token siempre, aunque `WAVE_AUTH_ENFORCE` no esté activo.

### Sincronización de la biblioteca

El servidor guarda un índice de la biblioteca en SQLite (`library.db`). Mac e iPhone se sincronizan contra él: cada dispositivo pide los cambios desde su último punto (`GET /api/sync/changes`) y envía los suyos (`POST /api/sync/push`). Si dos dispositivos cambian lo mismo, gana el cambio más reciente según el reloj del servidor.

**Qué se sincroniza**
- Pistas (identificadas por su hash SHA-256, así que renombrar o mover un archivo no lo duplica).
- Me gusta, canciones ocultas, orden y nombres de carpeta (hoy solo el iPhone envía Me gusta por aquí; el Mac sigue con `/api/likes`).
- Playlists y su contenido (el servidor ya las indexa; las apps aún no las leen de ahí).
- Los archivos de audio, con subidas reanudables y descargas por `GET /api/blob/<sha256>`.

**Carpetas elegidas.** Cada app sincroniza solo las carpetas que marques. Sin selección no se descarga, no se sube y no se borra nada. En el Mac se eligen en Ajustes. En iPhone, cada carpeta está «bajo demanda» (por defecto) o «sin conexión».

**Vista previa de borrados.** La sincronización no borra nada sin tu confirmación. El Mac enseña cuántos archivos y MB se borrarían, en local y en el servidor; si el plan cambia entre la vista previa y la confirmación, lo rechaza. El iPhone deja los borrados hechos en otros dispositivos en «Borrados pendientes» hasta que los confirmes.

**Copias modificadas nunca se borran.** Si un archivo local ya no coincide con la versión que se sincronizó, se conserva aunque se haya borrado en otro dispositivo.

**Papelera.** Borrar en el servidor mueve el archivo a `.wave-trash/AAAAMMDD/<sha256>`. Se puede restaurar (`track.restore`, `folder.restore`) durante 30 días. Después, un proceso en segundo plano lo elimina. Cambia el plazo con `WAVE_TRASH_DAYS`.

**Subidas.** Los trozos van a `.wave-uploads/` y se descartan si pasan 24 horas sin completarse. El límite por archivo es `WAVE_MAX_UPLOAD`. Si dos archivos distintos quieren la misma ruta, el segundo se guarda como `nombre (Dispositivo).mp3`.

### Migración desde la versión anterior

Al actualizar, importa el estado de los JSON antiguos (`play_stats.json`, `.wave-library.json`, `.wave-cloud/aliases.json` y `playlists/<usuario>/*.json`) al índice. Primero en seco: no escribe nada y muestra qué cambiaría.

```bash
python3 migrate_library.py --dry-run
python3 migrate_library.py
```

- Es idempotente: repetirlo no duplica nada.
- Si hay algo pendiente, antes copia los JSON a `migration-backup/<fecha>/`.
- `--base DIR` apunta a otro directorio de datos (por defecto, el del repo o `WAVE_BASE_DIR`).
- Los endpoints antiguos (`/api/like`, `/api/likes`, `/api/desktop/state`, `/api/playlists`, `/api/cloud/*`) siguen funcionando sobre el índice. `/api/health` los marca en `deprecated`.

### Variables de entorno

| Variable | Valor por defecto | Para qué sirve |
|---|---|---|
| `WAVE_AUTH_ENFORCE` | sin definir (0) | `1` exige token a todos los clientes. |
| `WAVE_AUTH_DB` | `wave_auth.db` | Base de dispositivos y códigos. |
| `WAVE_CORS_ORIGINS` | vacío | Orígenes web permitidos, separados por comas. |
| `WAVE_BASE_DIR` | carpeta del repo | Directorio de datos del servidor. |
| `WAVE_LIBRARY_DB` | `library.db` | Índice de la biblioteca. |
| `WAVE_SYNC_INTERVAL` | `60` | Segundos entre pasadas de hasheo y escaneo en segundo plano. |
| `WAVE_SYNC_BACKGROUND` | `1` | `0` desactiva los procesos en segundo plano, incluida la revisión de playlists ligadas (útil en tests). |
| `WAVE_TRASH_DAYS` | `30` | Días que se conserva la papelera. |
| `WAVE_MAX_UPLOAD` | `536870912` (512 MB) | Tamaño máximo de una subida, en bytes. |
| `SPOTIFY_CLIENT_ID` | sin definir | Client ID de tu app de Spotify. |
| `SPOTIFY_REDIRECT_URI` | sin definir | Dirección a la que Spotify devuelve la autorización del servidor. |
| `SPOTIFY_TOKEN_KEY` | sin definir | Clave con la que se cifra en disco la sesión de Spotify. |
| `BEATPORTDL_DIR` | `~/services/beatportdl` | Carpeta con `beatportdl`, su configuración y su sesión. |
| `RELAY_TOKEN` | sin definir | Token del relay de reportes (`/api/relay/errors`). En el servidor va en `/etc/wave/relay.env`; el Mac lo usa con `WAVE_RELAY_URL`. Despliegue en [`deploy/relay/README.md`](deploy/relay/README.md). |

### Despliegue con varios workers

El índice usa SQLite en modo WAL y un bloqueo de archivo, así que es seguro con varios workers. El hasheo, el escaneo y la purga de la papelera los hace un solo worker a la vez.

```bash
pip install gunicorn
gunicorn -w 4 -b 127.0.0.1:5002 app:app
```

Las pruebas de carga son manuales y no tocan datos reales:

```bash
python3 scripts/load_gunicorn.py
python3 scripts/load_20k.py
```

### Revertir

1. En cada Mac, desmarca todas las carpetas en Ajustes y pulsa «Guardar carpetas» (sin carpetas no se sincroniza nada). En iPhone, desconecta el servidor.
2. Si hace falta, desactiva la autenticación quitando `WAVE_AUTH_ENFORCE` y reiniciando.
3. Para volver al estado anterior de los JSON, restaura los archivos de `migration-backup/<fecha>/` sobre su sitio original. Los endpoints antiguos leen esos JSON.
4. Los archivos de audio nunca se tocan al migrar. Lo borrado después está en `.wave-trash/` hasta que pase el plazo.

## Spotify

Wave usa Spotify de dos formas, y cada una se autoriza por separado:

- El **Mac** controla la reproducción (Spotify Connect) y lista tus playlists.
- El **servidor** compara las canciones de una playlist con tu biblioteca. Sin su propia conexión, «Ver canciones» no funciona.

Reproducir desde Wave necesita Spotify Premium. El sonido sale por un dispositivo de Spotify (la app del Mac, un altavoz); Wave solo lo controla. De Spotify no se descarga audio: al pegar un enlace en iOS, el servidor busca cada canción en Beatport y la baja de allí ([Descargas de Beatport](#descargas-de-beatport-y-spotify)).

### 1. Registrar las direcciones de redirección

En [developer.spotify.com](https://developer.spotify.com/dashboard) crea una app (o usa la que ya tengas) y en Settings → Redirect URIs añade las dos:

```
http://127.0.0.1:43821/callback
https://tu-servidor/api/spotify/callback
```

La primera es la del Mac. La segunda es la del servidor: pon la dirección pública con la que entras, incluido el prefijo si nginx lo usa (por ejemplo `https://tu-dominio/wave/api/spotify/callback`). Si la app de Spotify está en modo desarrollo, añade además tu cuenta en User Management.

### 2. Configurar el servidor

El servidor necesita `openssl` instalado y estas tres variables, en el entorno del servicio o en el archivo `.env` de su directorio de datos:

```
SPOTIFY_CLIENT_ID=el Client ID de tu app
SPOTIFY_REDIRECT_URI=https://tu-servidor/api/spotify/callback
SPOTIFY_TOKEN_KEY=una clave larga y aleatoria
```

Puedes generar la clave con `openssl rand -base64 32`. `SPOTIFY_REDIRECT_URI` tiene que ser idéntica a la que registraste. Reinicia el servidor después de cambiarlas. La sesión se guarda cifrada en `spotify_session.bin` y los tokens no salen del servidor.

La búsqueda en el catálogo usa además `SPOTIFY_CLIENT_SECRET`.

### 3. Conectar desde el Mac

1. Da de alta el Mac en el servidor ([Acceso por dispositivo](#acceso-por-dispositivo)). El servidor no responde a las peticiones de Spotify sin token, aunque `WAVE_AUTH_ENFORCE` no esté activo.
2. Conecta la cuenta en el Mac y en el servidor siguiendo [Spotify en `desktop/README.md`](desktop/README.md#spotify).

## SoundCloud en streaming y playlists ligadas

Con Wave para Mac puedes buscar en SoundCloud y escuchar canciones y sets sin añadirlos a la biblioteca. El servidor baja cada pista con `yt-dlp` y `ffmpeg` a `.wave-stream-cache/`, una caché temporal (se limpia lo que lleva 20 minutos sin usarse, con un tope de 1 GB).

Una playlist ligada es una carpeta del servidor que sigue a una playlist de SoundCloud. Se crea con «Seguir en el servidor» en el Mac o descargando la playlist desde la web de Wave. El servidor la revisa cada 6 horas (el intervalo se cambia desde el Mac, mínimo 15 minutos) y baja las canciones nuevas. Si una revisión falla, reintenta a los 15 minutos, a la hora y a las 6 horas. Las canciones que desaparecen de SoundCloud no se borran: quedan marcadas como «Ya no está en la fuente».

Los pasos en la app están en [`desktop/README.md`](desktop/README.md#soundcloud).

## Descargas de Beatport y Spotify

En la pantalla Descargas de iOS se pueden pegar enlaces de canción y playlist de Beatport y de Spotify. El servidor los baja con [beatportdl](https://github.com/unspok3n/beatportdl), que necesita un plan de streaming de Beatport (`lossless` y `high` piden Professional, `medium` Advanced). De Spotify solo se lee la lista: cada canción se busca primero en Beatport. Sin cuenta de Spotify conectada solo se leen las primeras 100 canciones de una playlist. El dispositivo tiene que estar dado de alta.

Si una canción de Spotify no está en Beatport, o Beatport no deja descargarla, el servidor la busca en SoundCloud y la baja en MP3. Solo lo hace cuando coinciden artista y título, es la misma versión (un remix, edit, sped up, slowed, directo, instrumental o cover no pedido se descarta), el audio está completo y la duración no difiere en más de 5 segundos. Ante la duda no baja nada.

Si tampoco está en SoundCloud, la busca en YouTube con `yt-dlp` y el mismo filtro, y la baja en MP3. Necesita `yt-dlp`, `ffmpeg` y Node en el servidor; si `yt-dlp` no está en el `PATH` del servicio ni en `~/.local/bin`, indica la ruta en `YTDLP_BIN`. Las que no se consiguen en ningún sitio se muestran al terminar.

YouTube suele pedir inicio de sesión a los servidores. Mejor con una cuenta secundaria, porque Google puede bloquear la que se use así:

1. En una ventana privada del navegador, inicia sesión en YouTube.
2. En esa misma pestaña abre `https://www.youtube.com/robots.txt` y exporta las cookies de youtube.com en formato Netscape (por ejemplo con la extensión «Get cookies.txt LOCALLY»). Cierra la ventana.
3. Copia el archivo al servidor como `youtube_cookies.txt`, junto a `app.py` (o indica su ruta en `YTDLP_COOKIES`), con permisos `600`. No hace falta reiniciar.

El archivo da acceso a la cuenta: no lo compartas ni lo subas al repositorio.

## Playlists ligadas

Pega el enlace de una playlist de Spotify o de un set de SoundCloud en Descargas y deja «Descargas» como destino. El servidor crea una carpeta con el nombre de la playlist, baja las canciones y la revisa cada 6 horas (el intervalo se cambia, y se puede pausar, en el Mac: Descargas → Playlists ligadas). Solo baja lo que no había bajado antes; si borras un archivo no vuelve, y si una canción sale de la playlist tu archivo se queda. Las que no encuentra se reintentan en cada revisión. Si eliges otra carpeta, la playlist se descarga una sola vez y no se liga.

Por API, con el token de un dispositivo dado de alta (obligatorio para Spotify):

```bash
curl -X POST http://localhost:5002/api/download -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"url":"https://open.spotify.com/playlist/…"}'
# {"folder":"Nombre de la playlist","job_id":"…"}
curl -H "Authorization: Bearer $TOKEN" http://localhost:5002/api/sources
```

Instalación en el servidor:

1. Descarga el binario de Linux (`uname -m` dice si es amd64 o arm64) en `~/services/beatportdl/beatportdl` y dale permiso de ejecución. Para usar otra carpeta, define `BEATPORTDL_DIR`.
2. Ejecútalo una vez a mano desde esa carpeta. Pide usuario y contraseña y crea `beatportdl-config.yml` y `beatportdl-credentials.json`. Inicia sesión en el servidor; no copies la sesión del Mac, porque al renovarse una invalida la otra.
3. En `beatportdl-config.yml`, pon en `downloads_directory` una carpeta que solo use Wave: lo nuevo que aparezca ahí se mueve a la biblioteca. Con `quality: high` (m4a) los archivos ocupan mucho menos que en FLAC.
4. La configuración guarda la contraseña en claro: `chmod 600 beatportdl-config.yml beatportdl-credentials.json`, y usa una contraseña que no tengas en otro sitio.

## App de macOS

Ver [`desktop/README.md`](desktop/README.md). Build con Electron (`desktop/package.json`).

## App de iOS

Ver [`ios/README.md`](ios/README.md). Proyecto Xcode generado con XcodeGen (`ios/project.yml`).

## Descarga desde SoundCloud

1. Pega una URL de SoundCloud (canción) en el frontend web
2. Pulsa **DESCARGAR**
3. Espera a que termine y descarga el archivo(s)

Ejemplos de URLs compatibles:

- Canción: `https://soundcloud.com/artista/nombre-cancion`
- Playlist: `https://soundcloud.com/artista/sets/nombre-playlist` (se liga, ver «Playlists ligadas»; los archivos quedan en la biblioteca y la web no ofrece descargarlos)
- Usuario (todas sus canciones): `https://soundcloud.com/artista`

> **Nota**: los archivos descargados se guardan en `downloads/` en el servidor y no se versionan en git.
