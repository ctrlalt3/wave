# Incidente de seguridad en el servidor (9 de diciembre de 2026)

Documento para continuar este tema en otra conversación. Responde en español, directo y conciso.

## Tu tarea

Terminar de asegurar el servidor Ubuntu: `ssh ubuntu` (57.131.41.113, `tulopetas.duckdns.org`). Corre Wave (`~/services/wave`, unidad `sounddrop.service`), un sistema de trading (`~/services/trade`, Docker `tradeenv-*`), n8n y más servicios.

Pregunta antes de cambiar o borrar nada en el servidor. No muestres contenidos de `.env`, tokens ni claves.

## Qué pasó

- Entrada: nginx `:4033` → `claude-dashboard` `:4035` (`~/services/dashboard`). La ruta `/ws/terminal` daba una shell como `ubuntu` sin autenticación. `ubuntu` tiene sudo sin contraseña.
- Sesiones de la terminal el 3, 4 y 6 de diciembre desde 104.28.213.128, 104.28.245.127 y 149.113.111.235 (Firefox en Windows). Los equipos del usuario en los registros son Mac e iPhone (37.15.160.209, 79.116.216.238).
- Instalaron a mano el minero xmrig (`c3pool.org`) en `~/temp/cpu` y `/tmp/cpu` (`~/.bash_history`, líneas 1187-1212). Listaron `/home/ubuntu` por `/api/files`.
- No se encontraron claves SSH, usuarios, tareas cron ni unidades systemd nuevas desde el 1 de diciembre. No se puede descartar que escalaran a root.

## Ya hecho

- Minero detenido; archivos y evidencia en `~/cuarentena-20261209` (no borrar).
- Regla ufw de 4033 eliminada, `claude-dashboard` parado y deshabilitado, su línea en `~/services/keepalive-all.sh` comentada (copia en la cuarentena). Comprobado desde fuera: cerrado.
- Limpieza de disco: de 9,7 a 27 GB libres. Wave comprobado después: 2070 canciones, health 200.

## Pendiente, por prioridad

1. **Puertos publicados por Docker abiertos a internet** (se saltan ufw): 5432 TimescaleDB, 6379 Redis, 3000 Grafana, 5678 n8n, 9090 Prometheus. Propuesta: publicarlos solo en `127.0.0.1` y acceder por túnel SSH. El usuario aún no ha respondido. No se ha revisado si entraron por ahí.
2. **Rotar credenciales** (lo hace el usuario): claves del exchange, tokens de Claude, GitHub y Discord, secretos de los `.env`, clave SSH `github-actions`.
3. **Decidir si reinstalar el servidor** (recomendado).
4. Revisar otros puertos en escucha pública (9000, 4006, 4050, 4062, 4063, 3003, 3012, 631, 22000 y los vhosts 40xx de nginx) en busca de paneles sin autenticación.
5. `certbot.service` y `logrotate.service` en estado failed. El certificado caduca el 1 de febrero de 2027.
6. `jobhunt.service` y `hunter-api.service` se reinician en bucle e inflan syslog (según el análisis de disco; sin verificar).

No borres registros del sistema hasta cerrar la investigación.

## Espacio opcional (decide el usuario)

`orderbook_snapshots` 16 GB (historial de mercado, irreversible), modelos de Ollama 7,1 GB (se vuelven a descargar), n8n y openclaw globales 3,6 GB.
