# Design

## Context

- iOS (`ios/Wave/Downloads.swift`) valida que el enlace sea de SoundCloud, envía `POST /api/download {url, folder}` y sondea `/api/status/<id>` hasta 12 minutos.
- El servidor (`app.py`) valida la carpeta en `_start_folder_download`, descarga con scdl en un temporal bajo `downloads/` y mueve e indexa con `_import_downloads`. El estado se guarda con `_save_job`.
- En el Mac, Beatport baja con `beatportdl <url>` ejecutado en su carpeta (`desktop/harmonic/bridge.py`), recogiendo los archivos nuevos de `downloads_directory`. `/library/playlists/ID` se reescribe a `/playlists/share/ID`. Spotify se lee y se empareja en `desktop/playlist-convert.cjs` usando `desktop/beatport-client.cjs`.
- El servidor es **Ubuntu** (`~/services/wave`, unidad `sounddrop.service`, nginx con prefijo `/wave/`, gunicorn con varios workers según el README). `beatportdl` publica binarios para Linux amd64 y arm64 (última versión vista: v1.0.7), así que puede correr ahí. La arquitectura exacta del servidor no consta en el repo (`uname -m`).
- `beatportdl` exige un plan de streaming de Beatport; `lossless` y `high` piden Professional, `medium` Advanced. Su primer arranque es interactivo (usuario y contraseña) y deja `beatportdl-config.yml` y `beatportdl-credentials.json`.
- Restricción: otra sesión está editando `app.py`, `wave_security.py` y `desktop/ui/` (cambio `streaming-playlist-sync`).

## Goals / Non-Goals

**Goals:** enlaces de canción y playlist de Beatport y Spotify desde iOS, con el mismo destino y la misma cola que SoundCloud, sin dependencias nuevas.

**Non-Goals:** álbumes, charts, artistas, sellos; elegir coincidencias a mano; enlaces cortos `spotify.link` o URIs `spotify:`; cancelar desde iOS; que el Mac use la lógica del servidor.

## Decisions

### 1. Lógica en módulos nuevos, enganche mínimo al final
- `link_downloads.py`: validación de enlaces, ejecución de `beatportdl`, dispatch. Recibe `library`, `save_job` e `import_files` como argumentos; no importa `app`.
- `beatport_match.py`: búsqueda en la API v4 de Beatport y puntuación.
- `spotify_beatport.py`: lectura de Spotify y trabajo completo.

`app.py` solo cambia en la última tarea: en `start_download`, antes de la comprobación de SoundCloud, si `link_downloads.parse_link(url)` reconoce el enlace se exige `g.wave_device` y se llama a `_start_folder_download` con un parámetro nuevo `runner` (por defecto `run_scdl_into_folder`). Sin `folder`, se usa `Descargas`. Así se reutiliza toda la validación de carpeta. Se descarta un endpoint o blueprint aparte: iOS tendría dos rutas y habría que duplicar esa validación.

### 2. Validación de host
`parse_link` vive en `link_downloads.py` (no en `wave_security.py`, que está en edición) y sigue las reglas de `is_soundcloud_url`: `https`, puerto vacío o 443, sin `user@`, host en un conjunto exacto (`beatport.com`, `www.beatport.com`, `open.spotify.com`; sin comodín de subdominios). Rutas admitidas, con prefijo de idioma opcional (`/es/`, `/intl-es/`):

| Entrada | URL canónica |
|---|---|
| `/track/<slug>/<id>` | `https://www.beatport.com/track/<slug>/<id>` |
| `/playlists/share/<id>`, `/library/playlists/<id>` | `https://www.beatport.com/playlists/share/<id>` |
| `/track/<id>`, `/playlist/<id>` (Spotify) | tipo + id |

`id` numérico en Beatport y alfanumérico en Spotify; `slug` limitado a `[a-z0-9-]`. `beatportdl` y las peticiones reciben solo la URL canónica.

### 3. Ejecutar beatportdl
- `BEATPORTDL_DIR` (por defecto `~/services/beatportdl`): contiene el binario `beatportdl`, la configuración y la sesión; se ejecuta con ese `cwd`, como en el Mac. Se lee del entorno en cada trabajo. Errores distintos para: falta el binario, falta `beatportdl-config.yml` o `downloads_directory`, falta `beatportdl-credentials.json`.
- `downloads_directory` debe ser una carpeta dedicada a Wave. Foto antes y después (como `_snapshot` de `bridge.py`), mover solo los audios nuevos a un temporal bajo `downloads/.wave-uploads` con `shutil.move` (vale entre discos) y llamar a `_import_downloads`. Si hay error total o timeout, borrar los nuevos.
- Un `fcntl.flock` sobre `.wave-beatport.lock` serializa las ejecuciones entre workers: la carpeta de descarga y el token de renovación (de un solo uso) son compartidos. Mientras espera, el trabajo sigue `queued`.
- `stdin=DEVNULL`; `Error reading input string: EOF` no es un fallo; líneas con `status code`, `Territory Restricted` o `ERROR` sí. La salida cruda no se devuelve al cliente más allá de esas líneas recortadas.
- Timeout: 30 minutos por enlace de Beatport.

### 4. Spotify → Beatport
- Lectura: `spotify_account.Account(base_dir)` (`api` y `pages`, más `_track`), que ya funciona sobre los archivos de sesión; no hay que tocar ese módulo. Si no hay cuenta o la playlist está restringida, se lee `https://open.spotify.com/embed/<tipo>/<id>` (`__NEXT_DATA__`), como el Mac; con 100 resultados, `partial: true`.
- Coincidencias: se portan a Python `splitTitle`, `spotifyTrack`, `score` y `findOnBeatport` con los mismos umbrales y casos de test. Se descarta invocar Node en el servidor (dependencia nueva). El coste es mantener dos copias.
- Umbral de descarga: 0,62 o más, que es lo que el Mac considera `alta` o `media` (`isOk` en `desktop/ui/convert.js`). Las dudosas no se bajan porque nadie las revisa.
- Búsqueda: `requests` contra `api.beatport.com/v4/catalog/search/` con el token de `beatportdl-credentials.json`; si caduca, se renueva y se reescribe de forma atómica con permisos 600, dentro del mismo lock. Se usa el client id público que ya está en `beatport-client.cjs`.
- Secuencial: por cada canción, buscar, `beatportdl <url de la pista>`, importar. Lo ya importado se conserva si algo falla después. El lock se toma por canción. Límite total de 60 minutos; lo que quede se informa como no descargado.

### 5. Informar lo que falta
El estado añade `total`, `done_count`, `unmatched: [{title, reason}]` y `partial`. `status` es `done` aunque falten canciones. Es `error` si no se pudo leer el enlace, si falta o falla la configuración o la sesión, o si un enlace de Beatport no produjo ningún audio.

### 6. iOS
`DownloadLink.normalize` replica los hosts y rutas de la decisión 2. `DownloadStatus` decodifica los campos nuevos como opcionales. La fila muestra «n de total» y, al terminar, un `DisclosureGroup` con lo que falta. El plazo de sondeo pasa a 65 minutos para Beatport y Spotify; SoundCloud sigue en 12.

## Risks / Trade-offs

- Beatport puede bloquear por región o por IP de centro de datos → el error llega a la app; solo se confirma con una descarga real.
- El servidor sufrió una intrusión (2026-12-09) y las credenciales siguen sin rotar; `beatportdl-config.yml` guarda la contraseña en claro → `chmod 600`, contraseña única, y decisión del usuario antes de instalar.
- Copiar la sesión del Mac al servidor invalidaría una de las dos al renovarse → iniciar sesión por separado en el servidor.
- FLAC ocupa decenas de MB por canción y el disco es limitado → recomendar `quality: high` (m4a) salvo que se quiera lossless.
- La API de Beatport y el HTML del embed no son estables → errores explícitos y tests con respuestas simuladas.
- Un reinicio del servidor deja el trabajo a medias (igual que SoundCloud) → la app agota el plazo.

## Migration Plan

1. El usuario instala `beatportdl` para Linux en `~/services/beatportdl`, pone `downloads_directory` en una subcarpeta propia e inicia sesión una vez.
2. Desplegar los módulos nuevos y `app.py` en `ssh ubuntu:~/services/wave` (con copia previa) y reiniciar `sounddrop.service`.
3. Instalar la app en el iPhone 15 Pro y probar una canción y una playlist de cada servicio.

Revertir: restaurar `app.py`; los módulos nuevos quedan sin uso.

## Open Questions

- ¿Tiene la cuenta de Beatport un plan que permita la calidad deseada? Condiciona `quality` en la configuración, no el código.
