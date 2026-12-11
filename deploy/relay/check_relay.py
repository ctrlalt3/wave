#!/usr/bin/env python3
"""Verificador remoto del relay de reportes. Solo stdlib.

Lee WAVE_DEVICE_TOKEN y RELAY_TOKEN del entorno y nunca los imprime.
Uso: check_relay.py --url https://host/wave/api/relay/errors [--skip-rate]
Sale con 1 si algún check falla.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

MAX_BODY = 256 * 1024
BURST = 40


def call(method, url, headers, body=None):
    data = body if isinstance(body, bytes) else (None if body is None else json.dumps(body).encode())
    req = urllib.request.Request(url, data=data, method=method, headers=dict(headers))
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            status, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    except (urllib.error.URLError, OSError):
        return None, {}
    try:
        return status, json.loads(raw or b"{}")
    except ValueError:
        return status, {}


def items_of(payload):
    items = payload if isinstance(payload, list) else payload.get("items", [])
    return [i for i in items if isinstance(i, dict)]


def run(url, device_token, relay_token, skip_rate=False, out=print):
    url = url.rstrip("/")
    auth = {"Authorization": "Bearer " + device_token, "X-Relay-Token": relay_token}
    failures = []
    own_ids = []

    def check(name, ok):
        out(("ok    " if ok else "FALLA ") + name)
        if not ok:
            failures.append(name)

    probe = {"title": "relay-check", "message": "relay-check"}
    check("sin Bearer -> 401", call("POST", url, {"X-Relay-Token": relay_token}, probe)[0] == 401)
    check("sin X-Relay-Token -> 401",
          call("POST", url, {"Authorization": auth["Authorization"]}, probe)[0] == 401)

    big = json.dumps({"title": "relay-check", "message": "x" * (MAX_BODY + 1024)}).encode()
    check("cuerpo de 257 KB -> 413", call("POST", url, auth, big)[0] == 413)

    status, created = call("POST", url, auth,
                           {"title": "relay-check", "message": "relay-check " + os.urandom(4).hex()})
    item_id = created.get("id") if isinstance(created, dict) else None
    if item_id is not None:
        own_ids.append(item_id)
    check("POST válido -> 201", status == 201 and item_id is not None)

    status, peek = call("GET", url, auth)
    check("peek contiene el reporte", status == 200 and any(i.get("id") == item_id for i in items_of(peek)))

    status, _ = call("POST", url + "/ack", auth, {"ids": own_ids})
    check("ack -> 200", status == 200)
    own_ids = []

    status, peek = call("GET", url, auth)
    check("peek ya no lo contiene (borrado tras recogida)",
          status == 200 and not any(i.get("id") == item_id for i in items_of(peek)))

    if skip_rate:
        out("omitido límite de frecuencia (--skip-rate)")
    else:
        got = False
        for _ in range(BURST):
            status, body = call("POST", url, auth, {})
            if status == 429:
                got = True
                break
            if status == 201 and isinstance(body, dict) and body.get("id") is not None:
                own_ids.append(body["id"])
        check("ráfaga de POST {} -> 429", got)

    if own_ids:
        call("POST", url + "/ack", auth, {"ids": own_ids})
    return not failures


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url", required=True, help="URL de /api/relay/errors")
    p.add_argument("--skip-rate", action="store_true", help="omite el check de frecuencia (local sin nginx)")
    args = p.parse_args(argv)
    device, relay = os.environ.get("WAVE_DEVICE_TOKEN"), os.environ.get("RELAY_TOKEN")
    if not device or not relay:
        print("Faltan WAVE_DEVICE_TOKEN o RELAY_TOKEN en el entorno", file=sys.stderr)
        return 1
    return 0 if run(args.url, device, relay, args.skip_rate) else 1


if __name__ == "__main__":
    sys.exit(main())
