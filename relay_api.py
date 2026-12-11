"""Relay for error reports and suggestions coming from a real iPhone.

The iPhone cannot reach Astral (127.0.0.1 on the Mac), so it drops its reports here and the
desktop app polls them (GET -> forward to Astral -> ack). Astral's token never reaches this server.
Everything needs RELAY_TOKEN (X-Relay-Token); without it every route is a 404.
"""
import hmac
import json
import os
import threading
import time
import uuid
from pathlib import Path
from flask import Blueprint, jsonify, request

MAX_ITEM = 256 * 1024
MAX_ITEMS = 200
MAX_BYTES = 8 * 1024 * 1024
TTL = 7 * 86400
FIELDS = ('app', 'project', 'kind', 'title', 'message', 'stack', 'section', 'version', 'device', 'logs', 'userNote', 'at')


def _env_token(base):
    token = os.environ.get('RELAY_TOKEN', '').strip()
    env = Path(base) / '.env'
    if not token and env.exists():
        for line in env.read_text().splitlines():
            key, _, value = line.partition('=')
            if key.strip() == 'RELAY_TOKEN':
                token = value.strip().strip('"\'')
    return token


def register_relay_api(app, base, token=None, now=time.time):
    base = Path(base)
    secret = _env_token(base) if token is None else token
    directory = base / '.wave-cloud'
    file = directory / 'relay-buzon.json'  # cloud_api guarda sus errores en relay.json
    lock = threading.RLock()
    api = Blueprint('relay', __name__)

    def atomic(path, value):
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
        temp.write_text(json.dumps(value, ensure_ascii=False))
        os.replace(temp, path)

    def load():
        try:
            items = json.loads(file.read_text())
            return items if isinstance(items, list) else []
        except (OSError, ValueError):
            return []

    def fresh(items):
        return [i for i in items if now() - i.get('received', 0) <= TTL]

    @api.before_request
    def guard():
        if not secret:
            return jsonify(error='No encontrado.'), 404
        sent = request.headers.get('X-Relay-Token', '')
        if not hmac.compare_digest(sent.encode(), secret.encode()):
            return jsonify(error='Token no válido.'), 401

    @api.post('/api/relay/report')
    def report():
        if (request.content_length or 0) > MAX_ITEM or len(request.get_data(cache=True)) > MAX_ITEM:
            return jsonify(error='Informe demasiado grande.'), 413
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or not (body.get('message') or body.get('title')):
            return jsonify(error='Falta message o title.'), 400
        item = {k: body[k] for k in FIELDS if isinstance(body.get(k), str)}
        if isinstance(body.get('log'), list):
            item['logs'] = '\n'.join(str(x) for x in body['log'][-20:])
        with lock:
            items = fresh(load())
            if len(items) >= MAX_ITEMS or sum(len(json.dumps(i)) for i in items) >= MAX_BYTES:
                atomic(file, items)
                return jsonify(error='Buzón lleno.'), 429
            item.update(id=uuid.uuid4().hex, received=now())
            items.append(item)
            atomic(file, items)
        return jsonify(id=item['id']), 201

    @api.get('/api/relay/reports')
    def peek():
        with lock:
            items = fresh(load())
            return jsonify(items=items)

    @api.post('/api/relay/ack')
    def ack():
        body = request.get_json(silent=True)
        ids = body.get('ids') if isinstance(body, dict) else None
        if not isinstance(ids, list):
            return jsonify(error='Falta ids.'), 400
        gone = set(map(str, ids))
        with lock:
            items = fresh(load())
            kept = [i for i in items if i['id'] not in gone]
            atomic(file, kept)
        return jsonify(removed=len(items) - len(kept))

    app.register_blueprint(api)
