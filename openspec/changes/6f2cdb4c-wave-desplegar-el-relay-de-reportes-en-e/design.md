# Diseño: desplegar el relay de reportes en el servidor público

## Contexto

El relay de reportes vive en `cloud_api.py` (rama `87035854`, todavía sin fusionar, líneas ~345-407). Expone `POST`, `GET` (peek) y `ack` sobre `/api/relay/errors`:

- Autenticación: Bearer de dispositivo de Wave **y** cabecera `X-Relay-Token` (secreto compartido `RELAY_TOKEN`).
- `413` a partir de 256 KB por reporte.
- `429` solo por capacidad de la cola: 200 ítems / 8 MB. Wave no limita la frecuencia de envío.

El servidor público es `tulopetas.duckdns.org`, con `nginx` delante de:

- `sounddrop.service` (Flask en `:5000`, código en `~/services/wave`, drop-in `auth.conf` con `enforce=1`).
- `main-443` con el prefijo `/wave/`.

El despliegue depende de `87035854`. Hasta que esté fusionado, este ticket deja en el repo plantillas, scripts y runbook, sin ejecutar nada en el servidor.

## Decisiones

1. **Límite de frecuencia en nginx, no en Flask.** Wave no limita la frecuencia, así que se aplica `limit_req` en nginx:
   - `limit_req_zone` por IP binaria, `rate=30r/m`.
   - `limit_req zone=relay burst=20 nodelay;` y `limit_req_status 429;`.
   - Aplicado en `/wave/api/relay/` (443) y `/api/relay/` (`:5000`).
2. **Tamaño de cuerpo en nginx.** `client_max_body_size 256k;` en las mismas rutas. Así el rechazo ocurre antes de llegar a Flask. El `413` de la app queda como segunda línea.
3. **Secreto fuera del repo.** `RELAY_TOKEN` vive en `/etc/wave/relay.env` (modo `0600`), cargado por el drop-in `sounddrop.service.d/relay.conf` (`EnvironmentFile=`). Ningún valor de token entra en el repo ni en los artefactos.
4. **Copia previa y rollback.** Antes de tocar nada se copia la configuración actual a `~/wave-backup-relay-<ts>/`. El rollback restaura esa copia y recarga nginx y systemd.
5. **Quién despliega.** Claude despliega desde fuera del equipo, después de fusionar `87035854`. El equipo no hace `ssh`. `deploy/relay/deploy.sh` admite `--dry-run` (solo lista pasos, sin `sudo` ni escrituras).
6. **`/v1/updates` y ack son locales del Mac** (`127.0.0.1:47821`). No se despliegan. Solo se comprueban en la prueba de punta a punta.

## Artefactos previstos (tareas t2-t5)

- `deploy/relay/nginx/relay-zone.conf`, `relay-wave-prefix.conf`, `relay-root.conf`: snippets de nginx.
- `deploy/relay/sounddrop-relay.conf`: drop-in de systemd.
- `deploy/relay/deploy.sh`: copia previa, instalación, recarga, rollback.
- `deploy/relay/check_relay.py` + `tests/test_check_relay.py`: verificador remoto (401, 413, 429 por frecuencia, peek → ack → vacío).
- `deploy/relay/README.md` y enlace desde `README.md`: runbook.

## Riesgos y pendientes

- Si `87035854` cambia el nombre de la cabecera o las rutas, hay que actualizar snippets y verificador.
- El `limit_req` agrupa por IP: detrás de un proxy, `ProxyFix` (`x_for=1` en `app.py`) debe ser correcto o todos los clientes compartirán cubo.
- La prueba real (iPhone fuera de la LAN → Equipos con el Mac encendido) solo se puede hacer tras el despliegue.
