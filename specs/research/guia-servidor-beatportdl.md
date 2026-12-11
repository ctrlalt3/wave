# Asegurar el servidor e instalar beatportdl

Sale de las notas del 9 de diciembre (`incidente-servidor-2026-12-09.md`). No se ha vuelto a mirar el servidor para escribirlo.

Sigue el orden. Si instalas `beatportdl` antes de los pasos 1 a 3, tu contraseña de Beatport queda en una máquina en la que ya entró alguien.

Los bloques marcados «en el servidor» se ejecutan tras `ssh ubuntu`.

## 1. Decidir: reinstalar o limpiar

La entrada daba una shell como `ubuntu`, que tiene sudo sin contraseña, así que no se puede descartar que llegaran a root. **Reinstalar es lo recomendado.** Si reinstalas, copia antes `~/services` y las bases de datos, no restaures binarios ni claves, y salta al paso 3.

## 2. Cerrar los puertos de Docker (si no reinstalas)

> **Hecho el 10 de diciembre**: los cinco puertos solo escuchan en `127.0.0.1` (copia: `~/services/trade/docker-compose.yml.bak-puertos-20261210`; el compose de n8n se reconstruyó en `~/n8n-docker`). No ejecutes `docker compose up -d` sin nombrar servicios en `~/services/trade`: arrancaría el motor de trading, cuyo puerto 8000 sigue configurado como público.

Docker se salta ufw. Quedan abiertos a internet 5432, 6379, 3000, 5678 y 9090.

En el servidor, mira qué publica cada contenedor y desde qué carpeta:

```bash
docker ps --format '{{.Names}}\t{{.Ports}}\t{{.Label "com.docker.compose.project.working_dir"}}'
```

En cada `docker-compose.yml`, antepón `127.0.0.1:` a los puertos:

```yaml
ports:
  - "127.0.0.1:5432:5432"
```

Aplica el cambio desde esa carpeta (reinicia los contenedores, incluido el de trading):

```bash
docker compose up -d
```

Si usas n8n o Grafana desde fuera, entra por túnel desde el Mac:

```bash
ssh -L 3000:127.0.0.1:3000 -L 5678:127.0.0.1:5678 ubuntu
```

Comprueba lo que sigue escuchando en público y cierra los paneles sin contraseña:

```bash
sudo ss -tlnp | grep -v 127.0.0.1
```

No borres `~/cuarentena-20261209` ni los registros del sistema mientras investigas.

## 3. Cambiar credenciales

Da por leído todo lo que hubiera en `/home/ubuntu`.

- [ ] Claves del exchange (primero: mueven dinero). Revisa también el historial de operaciones y retiradas.
- [ ] Tokens de Claude, GitHub y Discord.
- [ ] Secretos de todos los `.env`.
- [ ] Clave SSH `github-actions`.
- [ ] Cuenta de Spotify conectada en Wave: quita el acceso y vuelve a conectarla.

## 4. Instalar beatportdl

1. En el servidor, mira la arquitectura:

```bash
uname -m
```

2. Descarga el binario de Linux que corresponda desde https://github.com/unspok3n/beatportdl/releases y déjalo en `~/services/beatportdl/beatportdl`.

3. Dale permiso y ejecútalo desde su carpeta. Pide usuario y contraseña:

```bash
cd ~/services/beatportdl && chmod 700 . && chmod +x beatportdl && ./beatportdl
```

Inicia sesión ahí mismo. No copies la sesión del Mac: al renovarse una, se invalida la otra. Usa una contraseña que no tengas en otro sitio.

4. En `beatportdl-config.yml`, pon una carpeta de descargas que solo use Wave (lo que aparezca en ella se mueve a la biblioteca). `high` ocupa mucho menos que `lossless`; ambas piden el plan Professional, y `medium` el Advanced.

```yaml
downloads_directory: /home/ubuntu/services/beatportdl/descargas
quality: high
```

5. Protege los archivos con la contraseña y la sesión:

```bash
chmod 600 ~/services/beatportdl/beatportdl-config.yml ~/services/beatportdl/beatportdl-credentials.json
```

## 5. Desplegar Wave

Esto sube también los arreglos de sincronización hechos el 10 de diciembre, no solo las descargas.

Copia de seguridad, desde el Mac:

```bash
ssh ubuntu 'cp -a ~/services/wave ~/wave-backup-$(date +%Y%m%d-%H%M%S)'
```

Subida, desde el Mac:

```bash
cd /Users/tulopetas/wave && rsync -av ./*.py requirements.txt ubuntu:services/wave/
```

`requirements.txt` ha cambiado. Mira qué Python usa el servicio:

```bash
ssh ubuntu 'systemctl cat sounddrop.service'
```

Con el `pip` de ese entorno, en el servidor, ejecuta `pip install -r ~/services/wave/requirements.txt`. Después reinicia y revisa el arranque:

```bash
ssh ubuntu 'sudo systemctl restart sounddrop.service && sleep 3 && systemctl status sounddrop.service --no-pager'
```

Para volver atrás, copia los `.py` de la carpeta de seguridad y reinicia.

## 6. Probar desde el iPhone

El iPhone tiene que estar dado de alta en el servidor. En Descargas, prueba en este orden:

1. Una canción de Beatport.
2. Una playlist corta de Beatport.
3. Una playlist corta de Spotify.

Si falla, el motivo está en:

```bash
ssh ubuntu 'journalctl -u sounddrop.service -n 80 --no-pager'
```

Beatport puede bloquear las IP de centros de datos. Eso solo se sabe con esta prueba.
