# Informe del incidente del servidor (revisión del 10 de diciembre de 2026)

Complementa `incidente-servidor-2026-12-09.md`. Revisión de solo lectura: no se cambió nada en el servidor.
**No subir a GitHub: describe agujeros abiertos.**

## Abierto ahora mismo (comprobado desde fuera, sin credenciales)

| Dirección | Qué es | Qué permite | Prueba |
|---|---|---|---|
| `https://tulopetas.duckdns.org:4031` | Syncthing, GUI sin usuario ni contraseña | Administrarlo: compartir carpetas del servidor, leer y escribir archivos | `/rest/system/status` → 200 |
| `/jobs/api/credentials` | JobHunt sin autenticación | Devuelve la contraseña completa guardada (campo `passwordFull`) | 200 |
| `/design` y `/api/` (443) | Open Design; nginx falsea Host y borra Origin | Manejar proyectos y agentes de IA del servidor (ejecución no probada) | `/api/projects`, `/api/agents` → 200 |
| `:5001` | Wave staging sin autenticación | Leer biblioteca; hay rutas de descarga, playlists y borrado | `/api/library` → 200 |

En los registros de nginx (desde el 24 de noviembre) no aparecen IPs ajenas usando con éxito las rutas `/rest/`, `/api/{projects,runs,agents,...}` ni `/jobs/api/`. La config de Syncthing no cambia desde el 10 de abril. No se revisaron accesos a 5001.

## Cómo entraron

nginx `:4033` → `claude-dashboard` `:4035`, ruta `/ws/terminal` sin autenticación: shell como `ubuntu` (sudo sin contraseña).

| Fecha (UTC) | IP | Actividad |
|---|---|---|
| 3 dic 18:40–20:24 | 104.28.213.128, 104.28.245.127 | Terminal (4 conexiones), listado de `/home/ubuntu` |
| 4 dic 01:28–01:49 | 104.28.245.127 | Panel de métricas, terminal (3 conexiones) |
| 6 dic ~06:24–06:48 | 149.113.111.235 | Terminal; minero arrancado a las 06:29 desde `/tmp/cpu` |
| 9 dic ~21:00 | (nosotros) | Minero parado, panel cerrado |

Mismo navegador en todas (Firefox 153, Windows). Minero xmrig contra `auto.c3pool.org:80`, workers `cpu9` y `cpu2`. Antes del 24 de noviembre no hay registros de nginx.

## Medidas tomadas, verificadas hoy

- Minero: no hay proceso ni ejecutables en `/tmp`, `/var/tmp`, `/dev/shm`, tras el reinicio de hoy 12:03.
- `claude-dashboard`: disabled e inactive; 4033 cerrado desde fuera; línea de keepalive comentada.
- Puertos Docker 5432, 6379, 3000, 5678, 9090: ahora solo en 127.0.0.1 (contenedores recreados hoy 09:20); cerrados desde fuera.
- Evidencia en `~/cuarentena-20261209`.
- Disco: 18 GB libres (82 %).

## Persistencia: no se encontró

- Usuarios con shell: solo root y ubuntu.
- `authorized_keys`: dos claves (`ctrlalt636@gmail.com`, `github-actions`), modificado el 30 de noviembre.
- Logins SSH desde el 1 de diciembre: IPs del usuario (37.15.160.209, 79.116.216.238, 79.117.246.78). Del 6 al 10, todos con la clave personal. Las apariciones de IPs atacantes en `auth.log` son los `zgrep` de la investigación de ayer.
- cron, unidades systemd (solo snaps y `sounddrop.service.d/auth.conf`), `ld.so.preload`, perfiles de shell: nada sospechoso.
- `dpkg --verify` sin binarios ni librerías alterados.
- n8n: 1 usuario, workflows sin cambios desde marzo.
- Postgres: roles esperados. Redis: vacío, config por defecto, **sin contraseña** (estuvo público). Los logs de contenedores se perdieron al recrearlos: no sirven para descartar accesos.

No descarta un rootkit: tuvieron acceso a sudo.

## Lo que el intruso pudo leer (dar por robado)

- `.env` de wave, trade, nexus, jobs, groca.
- `~/.ssh/github_actions` (clave privada; la pública `github-actions` sigue autorizada para entrar).
- `~/.claude/.credentials.json`, `~/.codex/auth.json`, `~/.git-credentials`, `~/.npmrc`.
- Token de Gmail (access y refresh) de ctrlalt636@gmail.com en `nexus.db` y sus copias.
- Cookies de LinkedIn y contraseña de Workday (arnauvn11@gmail.com) en `jobhunt.db`.
- Webhook de Discord en n8n.

## Facebook Business

No se encontraron credenciales ni tokens de Meta en el servidor (nombres de variables `.env`, bases SQLite, código). El panel tenía una sección de Instagram, sin token guardado. No hay relación demostrada. Vías indirectas posibles: contraseña reutilizada (la de Workday está publicada) o acceso al Gmail por el token.

## Pendiente

1. Cerrar 4031, 5001, `/jobs/`, `/design` y `/api/`; quitar la clave `github-actions` de `authorized_keys` (rompe el despliegue desde GitHub Actions hasta poner una nueva).
2. Usuario: contraseñas y 2FA (Facebook, Google), revocar acceso de la app a Gmail, cerrar sesiones de LinkedIn, cambiar Workday.
3. Usuario: rotar claves del exchange, Claude, Codex/OpenAI, GitHub, Discord y secretos de `.env`.
4. Reinstalar el servidor (recomendado).
5. `PasswordAuthentication yes` en SSH → desactivar.
6. Contraseña en Redis.
7. Revisar el resto de webs públicas (Nexus en 4064, LeadHunter en `/hunter-v2/`, 4036, 4037).
8. Certificado: caduca el 1 de febrero de 2027; ayer `certbot.service` fallaba.

## Actualización del 10 de diciembre, 13:10 UTC

### Cerrado (comprobado desde fuera)
- 4031 (Syncthing) y 5001 (Wave staging): reglas ufw eliminadas.
- `/design`, `/api/`, `/artifacts/`, `/frames/`, `/jobs/`: `allow 127.0.0.1; deny all;` en `main-443` → 403.
- Clave `github-actions` quitada de `authorized_keys`. El despliegue desde GitHub Actions fallará hasta crear una nueva.
- Copias previas en `~/cuarentena-20261209/cambios-20261210/`.
- Wave (443 y 5000) y la portada siguen respondiendo 200.
- Acceso por túnel: `ssh -L 4006:127.0.0.1:4006 -L 8384:127.0.0.1:8384 ubuntu`.

### Búsqueda de restos del intruso: nada encontrado
- Sin archivos cambiados durante las visitas, salvo el `config.json` del minero (en cuarentena). Limitación: ctime solo conserva el último cambio.
- Sin copias del binario (por hash) fuera de la cuarentena ni referencias a c3pool/xmrig en configs y servicios.
- Sin SUID ajenos a paquetes, procesos ocultos, módulos de kernel extraños (tainted=0) ni tareas `at`.
- `/etc/pam.d` cambió el 4 dic 06:13 durante una actualización automática; paquetes PAM, sudo y openssh verificados.
- Ejecutables nuevos: VS Code Server y beatportdl (instalado hoy).
- Hay fuerza bruta por contraseña contra SSH desde internet: desactivar `PasswordAuthentication`.

### App de trading
No se encontró ninguna app conectada a un banco en el servidor. `services/trade` se conecta a OKX: claves de lectura, de operar y de copy trading rellenas, más token de Telegram, todas legibles por el intruso. El bot tiene `OKX_SIMULATED_TRADING=1`; eso no indica si las claves son de la cuenta real.

### App de ingresos y gastos (MoneyTracker)
- Código en el disco externo: `/Volumes/General/Archivos-tulopetas/Documents/O23/money` y versiones en `Downloads/MoneyTrackerMobile-ios-*`. Usa Enable Banking (banco) y OKX.
- La app apunta a `https://tulopetas.duckdns.org:4043`; el servicio se llama `moneytracker-backend.service`.
- En el servidor `ubuntu` no está: sin servicio, archivos, vhost, regla ufw ni puerto 4043 a la escucha. No se encontró rastro de que se instalara.
- Sin revisar: el otro host de `~/.ssh/config`, `debian` (57.131.23.151).

## Inventario de credenciales del servidor (solo nombres)

| Credencial | Dónde |
|---|---|
| OKX: lectura, operar, copy trading | `services/trade/.env` |
| Token de Gmail | `services/nexus` (`nexus.db` y copias) |
| Workday, sesión de LinkedIn | `services/jobs/data/jobhunt.db` |
| GitHub | `.git-credentials` |
| Sesión de Claude | `.claude/.credentials.json` |
| Sesión de Codex | `.codex/auth.json` |
| Anthropic API, bot y webhook de Discord, n8n, openclaw, orchestrator | `agent-system/config/secrets.json` |
| OpenRouter | `.zshrc`, `.claude-code-router/config.json`, `.gemini/antigravity/code_tracker/…`, historial |
| Gemini | `.gemini/gemini-credentials.json` |
| Telegram | `services/trade/.env`, copias antiguas de openclaw en `.gemini/…` |
| TimescaleDB y Grafana: contraseña débil, **la misma** que las passphrases de OKX (operar y copy) | `services/trade/.env` |
| Wave | `services/wave/remote_token.txt`, `wave_auth.db` |
| Spotify client secret | `services/wave/.env` |
| Nexus API key | `services/nexus/.env` |
| CoinGecko | `services/trade/.env` |
| Beatport (creado el 10 dic, tras cerrar la entrada) | `services/beatportdl/` |

Sin credenciales de Facebook/Meta, Instagram, Stripe, AWS ni banco. Las contraseñas de `services/jobs/.env` parecen de ejemplo (los correos son `tu@email.com`).
