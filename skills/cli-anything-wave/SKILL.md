---
name: "cli-anything-wave"
description: "CLI para operar la app de música Wave desde un agente: biblioteca, carpetas, playlists, fuentes, descargas, sesión, party y control remoto, vía su API Flask real (--json, --dry-run, REPL)."
---

# cli-anything-wave

CLI para agentes que opera **Wave** (música: biblioteca, playlists, fuentes, descargas, sesión, party) a través de su API Flask real. No reimplementa nada: todas las escrituras van por la API; solo `library db-stats` lee `library.db` (SQLite en modo solo lectura).

## Instalación

```bash
uv tool install --editable /Users/tulopetas/wave/agent-harness
which cli-anything-wave
```

Requisitos: Python 3.10+ y Wave en marcha (`cd /Users/tulopetas/wave && .venv/bin/python app.py`, escucha en 127.0.0.1:5002). Si no responde, el error trae esa orden.

## Configuración y autenticación

- URL: `--url`, `WAVE_URL` o la config; por defecto `http://127.0.0.1:5002`.
- Token de dispositivo: `WAVE_TOKEN` o `~/.config/cli-anything-wave/config.json` (0600). La CLI nunca lo imprime.
- Primer uso: pide un código al dueño (`python3 auth.py new-code` en el repo de Wave) y ejecuta `cli-anything-wave auth enroll --code CÓDIGO --name mi-agente`. El código vale 10 minutos y un solo uso; el servidor limita a 10 intentos por minuto.
- `remote play` necesita `WAVE_REMOTE_TOKEN` en el entorno. Playlists: `--user` o `WAVE_USER` (por defecto `default`).

## Uso básico

```bash
cli-anything-wave --help
cli-anything-wave                         # REPL (por defecto sin subcomando)
cli-anything-wave --json server status    # --json va ANTES del grupo
cli-anything-wave --json folders list
cli-anything-wave --json playlists create "Viernes" --track "Alfa/uno.mp3"
cli-anything-wave playlists delete viernes --dry-run   # muestra la petición, no la envía
```

## Command Groups

### Cli

Opera Wave desde la terminal o un agente. Sin subcomando abre el REPL.

| Command | Description |
|---------|-------------|
| `repl` | Modo interactivo (por defecto sin subcomando). |

### Server

Estado del servidor.

| Command | Description |
|---------|-------------|
| `status` | Comprueba que Wave responde y si el token es válido. |

### Auth

Token de dispositivo: enrolar, estado, dispositivos.

| Command | Description |
|---------|-------------|
| `enroll` | Canjea el código por un token y lo guarda (0600). No imprime el token. |
| `status` | Muestra de dónde sale el token y si el servidor lo acepta. |
| `logout` | Borra el token guardado en la config (no revoca el dispositivo en el servidor). |
| `new-code` | Pide al servidor un código de enrolamiento nuevo (necesita token). |
| `devices` | Lista los dispositivos enrolados. |
| `revoke` | Revoca un dispositivo. |

### Folders

Carpetas de la biblioteca.

| Command | Description |
|---------|-------------|
| `list` | Carpetas con audio y su número de pistas. |
| `tracks` | Pistas de una carpeta con metadatos. |

### Library

Biblioteca: pistas, índice de sincronización, likes y estadísticas.

| Command | Description |
|---------|-------------|
| `all` | Todas las pistas (carpeta, archivo, tamaño). |
| `index` | Índice por contenido (SHA-256) con rutas y tipos. |
| `changes` | Registro de cambios de la biblioteca desde un cursor. |
| `stats` | Reproducciones por pista. |
| `likes` | Pistas con like. |
| `like` | Pone o quita el like de una pista (carpeta/archivo.ext). |
| `played` | Registra una reproducción. |
| `db-stats` | Resumen leyendo library.db en solo lectura (sin servidor). |

### Metadata

Metadatos de pistas.

| Command | Description |
|---------|-------------|
| `get` | Metadatos de una pista (carpeta/archivo.ext). |
| `batch` | Metadatos de varias pistas (máx. 500). |

### Sources

Playlists enlazadas a SoundCloud/Spotify que Wave refresca solo.

| Command | Description |
|---------|-------------|
| `list` | Carpetas con su fuente y estado de refresco. |
| `changes` | Refrescos que añadieron canciones y fuentes que fallan. |
| `add` | Enlaza una carpeta existente con una playlist (solo guarda; no descarga). |
| `set` | Cambia el intervalo o pausa/reanuda el refresco. |
| `remove` | Quita el enlace (la carpeta y sus archivos se quedan). |
| `sync` | Lanza un refresco ahora (descarga lo nuevo: necesita red). Devuelve job_id. |

### Playlists

Playlists de un usuario (--user, WAVE_USER, por defecto «default»).

| Command | Description |
|---------|-------------|
| `list` | Lista las playlists. |
| `show` | Una playlist con sus pistas. |
| `create` | Crea una playlist. |
| `rename` | Cambia el nombre. |
| `set-tracks` | Sustituye todas las pistas (permite reordenar). |
| `add` | Añade pistas (sin duplicar). |
| `remove` | Quita pistas. |
| `delete` | Borra la playlist (las pistas no se tocan). |

### Download

Descargas (SoundCloud; Spotify/Beatport exigen token). Necesitan red.

| Command | Description |
|---------|-------------|
| `start` | Inicia una descarga y devuelve job_id (sigue con `jobs status`). |
| `info` | Cuántas pistas hay ya en la carpeta (local, sin red). |

### Jobs

Trabajos de descarga.

| Command | Description |
|---------|-------------|
| `status` | Estado de un trabajo (queued, downloading, done, error). |

### Sessions

Carpeta «sesion/»: listado, historial, restauración.

| Command | Description |
|---------|-------------|
| `list` | Carpetas y archivos de la sesión. |
| `history` | Historial de altas y bajas. |
| `mkdir` | Crea una carpeta bajo sesion/ (p. ej. sesion/viernes). |
| `restore` | Restaura un archivo borrado según el id del historial. |

### Remote

Control remoto del reproductor.

| Command | Description |
|---------|-------------|
| `poll` | Último comando remoto recibido. |
| `play` | Pide al reproductor activo que ponga una pista. Necesita WAVE_REMOTE_TOKEN en el entorno. |

### Party

Salas party (sincronización de reproducción).

| Command | Description |
|---------|-------------|
| `create` | Crea una sala: devuelve code y host_id. |
| `active` | Salas activas. |
| `poll` | Estado actual de la sala. |
| `sync` | El anfitrión publica su estado. |
| `request` | Un miembro pide cambiar de pista. |
| `set-mode` | Quién puede cambiar la pista. |
| `announce` | El anfitrión publica su nombre para el escaneo cercano. |
| `leave` | Sale de la sala (el anfitrión la cierra). |

### Events

Eventos del servidor.

| Command | Description |
|---------|-------------|
| `status` | /api/events está desactivado en el servidor (devuelve status=disabled); usa `party poll` o `remote poll`. |

## Ejemplos

### Primer uso
```bash
cli-anything-wave --json server status
cli-anything-wave auth enroll --code ABCD2345 --name mi-agente
cli-anything-wave --json auth status
```

### Explorar y montar una playlist
```bash
cli-anything-wave --json folders list
cli-anything-wave --json folders tracks "Alfa"
cli-anything-wave --json playlists create "Viernes" --track "Alfa/uno.mp3" --user yo
cli-anything-wave --json playlists add viernes "Beta/tres.mp3" --user yo
cli-anything-wave --json playlists show viernes --user yo
```

### Fuentes y descargas (necesitan red)
```bash
cli-anything-wave --json sources add "Alfa" "https://soundcloud.com/a/sets/b"
cli-anything-wave --json download start "https://soundcloud.com/a/sets/b" --folder Alfa
cli-anything-wave --json jobs status JOB_ID --wait --timeout 600
```

## Para agentes

1. Usa siempre `--json` (antes del grupo). La salida es JSON parseable.
2. Código de salida 0 = bien; 1 = error. Con `--json` el error sale en stdout como `{"error","message","status","hint"}`; sin él, en stderr.
3. `hint` dice qué hacer: enrolar si es 401, arrancar el servidor si no responde.
4. Antes de una escritura destructiva (`playlists delete`, `sources remove`, `auth revoke`, `sessions restore`) usa `--dry-run` para ver la petición.
5. Las pistas se nombran `carpeta/archivo.ext` (el campo `relPath` de `folders tracks`).
6. Las escrituras van siempre por la API; `library db-stats` es la única lectura directa (SQLite en solo lectura).
7. No descargues nada sin que el usuario lo pida: `download start` y `sources sync` usan red y cuentas.
8. `events status` devuelve `{"status":"disabled"}`: el servidor no emite eventos; usa `party poll` o `remote poll`.

## Version

1.0.0