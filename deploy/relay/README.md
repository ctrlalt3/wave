# Relay de reportes: runbook de despliegue

El relay guarda los reportes de errores que envían las apps (`/api/relay/errors`) hasta que el Mac los recoge. Este runbook lo despliega en el servidor público y lo comprueba de extremo a extremo.

## Requisitos

- La rama `87035854` (endpoints `/api/relay/errors`) está fusionada en `main` y desplegada en `~/services/wave`. `deploy.sh` lo comprueba antes de instalar nada.
- Acceso `sudo` en el servidor para el usuario del servicio.
- Un código de alta para el dispositivo de comprobación (`relay-check`), generado en el servidor.
- El token del relay (`RELAY_TOKEN`). Lo elige la persona; nunca va en el repo ni en este documento.

## Límites que se comprueban

| Límite | Dónde se aplica | Respuesta |
|---|---|---|
| Cuerpo mayor de 256 KB | nginx (`client_max_body_size 256k`) | 413 |
| Más de 30 peticiones/min por cliente (ráfaga 20) | nginx (`limit_req`, `limit_req_status 429`) | 429 |
| Capacidad del relay (200 ítems / 8 MB) | Flask (`cloud_api.py`) | 429 |
| Sin Bearer o sin `X-Relay-Token` | Flask | 401 |
| Reporte recogido | `POST /api/relay/errors/ack` | 200; ya no aparece en el peek |

Las plantillas están en `deploy/relay/nginx/` (`relay-zone.conf`, `relay-root.conf`, `relay-wave-prefix.conf`) y el drop-in de systemd en `deploy/relay/sounddrop-relay.conf`.

## 1. Alta temporal del dispositivo `relay-check`

En el servidor, desde la carpeta del servicio (con `WAVE_AUTH_DB` si el servicio lo define):

```bash
cd ~/services/wave
python3 auth.py new-code
```

Canjea el código contra `POST /api/auth/enroll` con el nombre `relay-check`. Guarda el token en un fichero 0600 en lugar de imprimirlo:

```bash
umask 077
curl -s -X POST http://127.0.0.1:5002/api/auth/enroll \
  -H 'Content-Type: application/json' \
  -d '{"code":"CODIGO","name":"relay-check"}' \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])' > ~/relay-check.token
```

Después exporta `WAVE_DEVICE_TOKEN` y `RELAY_TOKEN` en tu sesión sin mostrarlos (`WAVE_DEVICE_TOKEN=$(cat ~/relay-check.token)`). Borra el fichero cuando termines.

## 2. Despliegue: `deploy.sh`

Se ejecuta en el servidor, como el usuario del servicio. Pasa el token por stdin solo la primera vez, si `/etc/wave/relay.env` no existe:

```bash
bash deploy/relay/deploy.sh --dry-run     # lista los pasos, sin sudo ni escrituras
bash deploy/relay/deploy.sh               # copia previa, instalación y recarga
```

`deploy.sh` hace, en orden:

1. Copia `/etc/nginx`, el drop-in de `sounddrop` y `relay.json` en `~/wave-backup-relay-<fecha>/`.
2. Comprueba que `cloud_api.py` contiene `/api/relay/errors`. Si no, sale sin instalar nada.
3. Crea `/etc/wave/relay.env` (0600) si no existe.
4. Instala el drop-in (`/etc/systemd/system/sounddrop.service.d/relay.conf`) y los snippets de nginx en `/etc/nginx/conf.d/` y `/etc/nginx/snippets/`.
5. Ejecuta `nginx -t`, recarga nginx, hace `daemon-reload`, reinicia `sounddrop` y espera un 200 en `/api/health`.

Variables opcionales: `WAVE_DIR` (por defecto `~/services/wave`) y `HEALTH_URL`.

### Includes en los vhosts

`deploy.sh` no edita los vhosts. Añade a mano estas dos líneas dentro del bloque `server` correspondiente y vuelve a ejecutar el script (o `sudo nginx -t && sudo systemctl reload nginx`):

- `sounddrop` (:5000): `include /etc/nginx/snippets/wave-relay-root.conf;`
- `main-443` (ruta `/wave/`): `include /etc/nginx/snippets/wave-relay-wave-prefix.conf;`

El script avisa con `[falta]` si alguno no aparece en `/etc/nginx/sites-enabled/`.

## 3. Comprobación: `check_relay.py`

Solo usa la biblioteca estándar. Lee `WAVE_DEVICE_TOKEN` y `RELAY_TOKEN` del entorno y no los imprime. Sale con 1 si algún check falla.

```bash
python3 deploy/relay/check_relay.py --url https://tulopetas.duckdns.org/wave/api/relay/errors
python3 deploy/relay/check_relay.py --url http://127.0.0.1:5000/api/relay/errors
```

Comprueba: sin Bearer y sin `X-Relay-Token` dan 401; un cuerpo de 257 KB da 413; un POST válido da 201; el peek lo contiene; el ack da 200; el peek ya no lo contiene; una ráfaga de POST da 429. La comprobación de frecuencia solo tiene sentido con nginx delante. Usa `--skip-rate` únicamente en pruebas locales sin nginx.

El verificador ejecuta su propio test sin Flask:

```bash
python3 -m unittest tests.test_check_relay -v
```

## 4. Prueba de extremo a extremo

Requisitos: el Mac encendido, con `WAVE_RELAY_URL` y `RELAY_TOKEN` configurados.

1. Desde un iPhone Debug fuera de la red local, envía una sugerencia.
2. Comprueba que aparece en Equipos en 5 minutos como máximo.
3. Comprueba con `check_relay.py` (o `GET /api/relay/errors`) que el relay queda vacío tras la recogida.
4. En el Mac, `/v1/updates` y su ack se prueban contra `127.0.0.1:47821`. Este endpoint es local y no se despliega.

## 5. Revocar `relay-check`

Cuando termines, revoca el dispositivo. Busca su id con `GET /api/auth/devices` (con un token válido) y bórralo:

```bash
curl -s -H "Authorization: Bearer $WAVE_DEVICE_TOKEN" https://tulopetas.duckdns.org/wave/api/auth/devices
curl -s -X DELETE -H "Authorization: Bearer $WAVE_DEVICE_TOKEN" \
  https://tulopetas.duckdns.org/wave/api/auth/devices/<deviceId>
```

Después borra `~/relay-check.token` y las variables de tu sesión.

## 6. Rollback

Cada despliegue deja su copia en `~/wave-backup-relay-<fecha>/`. Si algo falla, `deploy.sh` imprime el comando exacto. Para restaurar:

```bash
bash deploy/relay/deploy.sh --rollback ~/wave-backup-relay-<fecha>
```

El rollback mueve la configuración actual de nginx a `/etc/nginx.pre-rollback-<fecha>`, restaura la copia, recarga y comprueba `/api/health`. No toca `/etc/wave/relay.env`; bórralo a mano si ya no hace falta. Para ver el efecto sin escribir nada: `bash deploy/relay/deploy.sh --rollback <dir> --dry-run`.

Referencias: [README principal](../../README.md#variables-de-entorno) (variable `RELAY_TOKEN`).
