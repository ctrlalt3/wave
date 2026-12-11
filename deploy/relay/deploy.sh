#!/bin/bash
# Despliega el relay de reportes (/api/relay/errors) en el servidor.
# Se ejecuta EN el servidor, como el usuario del servicio (usa sudo).
#
#   deploy.sh                  copia previa + instalación + recarga
#   deploy.sh --dry-run        lista los pasos sin sudo ni escrituras
#   deploy.sh --rollback DIR   restaura la copia DIR y recarga
#
# El token del relay se lee de stdin solo si /etc/wave/relay.env no existe:
#   deploy.sh < fichero_con_el_token    (o se pide sin eco si hay terminal)
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
WAVE_DIR="${WAVE_DIR:-$HOME/services/wave}"
SERVICE="sounddrop"
DROPIN_DIR="/etc/systemd/system/$SERVICE.service.d"
RELAY_ENV="/etc/wave/relay.env"
RELAY_JSON="$WAVE_DIR/.wave-cloud/relay.json"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:5002/api/health}"

DRY=0
ROLLBACK=""

usage() {
    sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
    exit "${1:-0}"
}

while [ $# -gt 0 ]; do
    case "$1" in
        --dry-run) DRY=1 ;;
        --rollback) ROLLBACK="${2:?--rollback necesita el directorio de la copia}"; shift ;;
        -h|--help) usage 0 ;;
        *) echo "Opción desconocida: $1" >&2; usage 2 ;;
    esac
    shift
done

step() { printf '\n== %s\n' "$*"; }

# Ejecuta el comando, o solo lo muestra en --dry-run.
run() {
    if [ "$DRY" = 1 ]; then
        printf '  + %s\n' "$*"
    else
        "$@"
    fi
}

health() {
    step "Comprobando $HEALTH_URL"
    if [ "$DRY" = 1 ]; then
        printf '  + curl %s (espera 200)\n' "$HEALTH_URL"
        return
    fi
    local code=""
    for _ in $(seq 1 15); do
        code=$(curl -s -o /dev/null -w '%{http_code}' "$HEALTH_URL" || true)
        [ "$code" = 200 ] && { echo "  /api/health 200"; return; }
        sleep 1
    done
    echo "ERROR: /api/health devolvió '$code'" >&2
    exit 1
}

reload_all() {
    step "Validando y recargando nginx y $SERVICE"
    run sudo nginx -t
    run sudo systemctl reload nginx
    run sudo systemctl daemon-reload
    run sudo systemctl restart "$SERVICE"
    health
}

rollback() {
    local dir="$1"
    local ts
    ts=$(date +%Y%m%d-%H%M%S)
    if [ "$DRY" = 0 ] && [ ! -d "$dir/nginx" ]; then
        echo "ERROR: $dir no parece una copia de deploy.sh (falta nginx/)" >&2
        exit 1
    fi

    step "Restaurando /etc/nginx desde $dir (la actual queda en /etc/nginx.pre-rollback-$ts)"
    run sudo mv /etc/nginx "/etc/nginx.pre-rollback-$ts"
    run sudo cp -a "$dir/nginx" /etc/nginx

    step "Restaurando $DROPIN_DIR"
    run sudo rm -rf "$DROPIN_DIR"
    if [ "$DRY" = 1 ] || [ -d "$dir/$SERVICE.service.d" ]; then
        run sudo cp -a "$dir/$SERVICE.service.d" "$DROPIN_DIR"
    fi

    if [ "$DRY" = 1 ] || [ -f "$dir/relay.json" ]; then
        step "Restaurando $RELAY_JSON"
        run sudo cp -a "$dir/relay.json" "$RELAY_JSON"
    fi

    reload_all
    echo
    echo "Rollback hecho. $RELAY_ENV no se toca; bórralo a mano si ya no hace falta."
}

if [ "$DRY" = 1 ]; then
    echo "(dry-run: no se ejecuta nada)"
fi

if [ -n "$ROLLBACK" ]; then
    rollback "$ROLLBACK"
    exit 0
fi

BACKUP="$HOME/wave-backup-relay-$(date +%Y%m%d-%H%M%S)"
trap 'echo >&2; echo "Falló un paso. Para volver atrás: $0 --rollback $BACKUP" >&2' ERR

# 1. Copia previa
step "1. Copia previa en $BACKUP"
run mkdir -m 700 "$BACKUP"
run sudo cp -a /etc/nginx "$BACKUP/nginx"
if [ "$DRY" = 1 ] || [ -d "$DROPIN_DIR" ]; then
    run sudo cp -a "$DROPIN_DIR" "$BACKUP/$SERVICE.service.d"
fi
if [ "$DRY" = 1 ] || [ -f "$RELAY_JSON" ]; then
    run sudo cp -a "$RELAY_JSON" "$BACKUP/relay.json"
fi

# 2. El servicio debe tener el relay (rama 87035854 fusionada)
step "2. Comprobando que $WAVE_DIR/cloud_api.py expone /api/relay/errors"
if [ "$DRY" = 1 ]; then
    printf '  + grep -q /api/relay/errors %s\n' "$WAVE_DIR/cloud_api.py"
elif ! grep -q '/api/relay/errors' "$WAVE_DIR/cloud_api.py"; then
    trap - ERR
    echo "ERROR: cloud_api.py no tiene /api/relay/errors; falta fusionar 87035854. No se ha instalado nada." >&2
    exit 1
fi

# 3. Token del relay, fuera del repo
step "3. $RELAY_ENV (0600)"
if [ "$DRY" = 1 ]; then
    printf '  + si no existe: leer token de stdin y escribir RELAY_TOKEN=*** en %s (0600)\n' "$RELAY_ENV"
elif sudo test -f "$RELAY_ENV"; then
    echo "  Ya existe; se deja como está."
else
    if [ -t 0 ]; then
        read -rsp "  Token del relay: " token
        echo
    else
        IFS= read -r token || true
    fi
    if [ -z "${token:-}" ]; then
        trap - ERR
        echo "ERROR: token vacío. Pásalo por stdin." >&2
        exit 1
    fi
    sudo install -d -m 755 /etc/wave
    sudo install -m 600 -o root -g root /dev/null "$RELAY_ENV"
    printf 'RELAY_TOKEN=%s\n' "$token" | sudo tee "$RELAY_ENV" >/dev/null
    unset token
    echo "  Creado (token no mostrado)."
fi

# 4. Instalación y recarga
step "4. Instalando drop-in de systemd y snippets de nginx"
run sudo install -d -m 755 "$DROPIN_DIR"
run sudo install -m 644 "$SRC/sounddrop-relay.conf" "$DROPIN_DIR/relay.conf"
run sudo install -m 644 "$SRC/nginx/relay-zone.conf" /etc/nginx/conf.d/wave-relay-zone.conf
run sudo install -d -m 755 /etc/nginx/snippets
run sudo install -m 644 "$SRC/nginx/relay-root.conf" /etc/nginx/snippets/wave-relay-root.conf
run sudo install -m 644 "$SRC/nginx/relay-wave-prefix.conf" /etc/nginx/snippets/wave-relay-wave-prefix.conf

cat <<'EOF'

  Los include de los vhosts se añaden a mano (dentro de cada bloque server):
    sounddrop (:5000):  include /etc/nginx/snippets/wave-relay-root.conf;
    main-443 (/wave/):  include /etc/nginx/snippets/wave-relay-wave-prefix.conf;
  Si aún no están, añádelos y vuelve a ejecutar: sudo nginx -t && sudo systemctl reload nginx
EOF
if [ "$DRY" = 0 ]; then
    for snip in wave-relay-root.conf wave-relay-wave-prefix.conf; do
        if grep -rqs "snippets/$snip" /etc/nginx/sites-enabled/; then
            echo "  [ok] $snip incluido"
        else
            echo "  [falta] $snip no aparece en /etc/nginx/sites-enabled/"
        fi
    done
fi

reload_all

[ "$DRY" = 1 ] && exit 0
echo
echo "Desplegado. Copia previa: $BACKUP"
echo "Rollback: $0 --rollback $BACKUP"
