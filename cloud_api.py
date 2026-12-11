"""Versioned, additive folder uploads shared by Wave desktop and iOS."""
import fcntl
import hashlib
import hmac
import json
import os
import shutil
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import quote
from flask import Blueprint, jsonify, request, send_file

AUDIO = {'.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.opus', '.aiff', '.aif', '.webm'}
# Error relay towards Astral: only contract fields are kept (`logs` never travels through the relay).
RELAY_FIELDS = ('title', 'message', 'stack', 'extra', 'notes')
UPDATE_FIELDS = {'id', 'title', 'message', 'date'}
UPDATE_LIMITS = {'id': 128, 'title': 120, 'message': 1000, 'date': 40}
UPDATE_MAX_ITEMS, UPDATE_MAX_IDS, UPDATE_ID_MAX, UPDATE_PUT_MAX, UPDATE_ACK_MAX = 50, 50, 128, 64 * 1024, 8 * 1024
RELAY_ITEM_MAX, RELAY_MAX_ITEMS, RELAY_MAX_BYTES, RELAY_TTL = 256 * 1024, 200, 8 * 1024 * 1024, 7 * 86400


class SharedRLock:
    """Re-entrant lock held across threads and gunicorn workers (RLock + flock on a lock file)."""
    def __init__(self, path):
        self._r, self._path, self._fd, self._depth = threading.RLock(), str(path), None, 0

    def __enter__(self):
        self._r.acquire()
        try:
            if self._depth == 0:
                self._fd = open(self._path, 'a')
                fcntl.flock(self._fd, fcntl.LOCK_EX)
            self._depth += 1
        except BaseException:
            if self._fd and self._depth == 0:
                self._fd.close()
                self._fd = None
            self._r.release()
            raise
        return self

    def __exit__(self, *_):
        try:
            self._depth -= 1
            if self._depth == 0:
                self._fd.close()
                self._fd = None
        finally:
            self._r.release()


def register_cloud_api(app, base, stats_lock):
    base = Path(base)
    library = (base / 'downloads').resolve()
    cloud = base / '.wave-cloud'
    blobs = cloud / 'blobs'
    journals = cloud / 'operations'
    for directory in (blobs, journals):
        directory.mkdir(parents=True, exist_ok=True)
    cache_file = cloud / 'hash-cache.json'
    hashes = json.loads(cache_file.read_text()) if cache_file.exists() else {}
    aliases_file = cloud / 'aliases.json'
    lock = SharedRLock(cloud / '.lock')

    def compat():
        return app.extensions.get('wave_compat')
    api = Blueprint('cloud', __name__)

    def atomic(file, value):
        temp = file.with_name(file.name + '.' + uuid.uuid4().hex + '.tmp')
        temp.write_text(json.dumps(value, ensure_ascii=False))
        os.replace(temp, file)

    def target(value, audio=True):
        if not isinstance(value, str) or not value or len(value) > 1500 or '\\' in value:
            raise ValueError('Ruta no válida.')
        parts = value.split('/')
        if len(parts) < (2 if audio else 1) or any(not p or p in ('.', '..') or p.startswith('.') for p in parts):
            raise ValueError('Ruta no válida.')
        result = library.joinpath(*parts)
        if not result.resolve().is_relative_to(library) or any(p.is_symlink() for p in [result, *result.parents] if p != library.parent):
            raise ValueError('Ruta fuera de la biblioteca.')
        if audio and result.suffix.lower() not in AUDIO:
            raise ValueError('Formato no admitido.')
        return result

    def digest(file):
        h = hashlib.sha256()
        with file.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                h.update(chunk)
        return h.hexdigest()

    def store(file):
        key = digest(file)
        dest = blobs / key
        if not dest.exists():
            tmp = blobs / (key + '.' + uuid.uuid4().hex)
            shutil.copyfile(file, tmp)
            os.replace(tmp, dest)
        return key

    def current(path):
        file = target(path)
        return digest(file) if file.is_file() else None

    def install(path, key):
        file = target(path)
        if key is None:
            file.unlink(missing_ok=True)
            return
        file.parent.mkdir(parents=True, exist_ok=True)
        temp = file.with_name('.wave-' + uuid.uuid4().hex)
        shutil.copyfile(blobs / key, temp)
        os.replace(temp, file)

    alias_cache = {'mtime': None, 'value': {}}
    def canonical(path):
        mtime = aliases_file.stat().st_mtime_ns if aliases_file.exists() else None
        if alias_cache['mtime'] != mtime:
            alias_cache['value'] = json.loads(aliases_file.read_text()) if mtime else {}
            alias_cache['mtime'] = mtime
        aliases = alias_cache['value']
        seen = set()
        while path in aliases and path not in seen:
            seen.add(path)
            path = aliases[path]
        return path

    def operation(identifier):
        if not isinstance(identifier, str) or not identifier.isalnum() or len(identifier) != 32:
            raise ValueError('Actualización no válida.')
        file = journals / (identifier + '.json')
        if not file.exists():
            raise ValueError('Actualización no encontrada.')
        return file, json.loads(file.read_text())

    def commit(changes):
        before = {p: current(p) for p in changes}
        changed = {p: key for p, key in changes.items() if before[p] != key}
        for p in changed:
            if before[p] is not None:
                store(target(p))
        identifier = uuid.uuid4().hex
        value = {'id': identifier, 'created': time.time(), 'expires': time.time() + 1800,
                 'before': {p: before[p] for p in changed}, 'after': changed, 'status': 'prepared'}
        journal = journals / (identifier + '.json')
        atomic(journal, value)
        try:
            for p, key in changed.items():
                install(p, key)
            value['status'] = 'committed'
            atomic(journal, value)
        except Exception:
            for p, key in value['before'].items():
                install(p, key)
            value['status'] = 'failed'
            atomic(journal, value)
            raise
        if compat():
            compat().rescan()
        return {'id': identifier, 'expires': value['expires'], 'changed': len(changed)}

    # Recover a file transaction interrupted during process shutdown.
    with lock:  # another worker may be mid-commit: wait for it before judging a journal
        for journal in journals.glob('*.json'):
            value = json.loads(journal.read_text())
            if value.get('status') == 'prepared':
                for p, key in value['before'].items():
                    install(p, key)
                value['status'] = 'failed'
                atomic(journal, value)

    @api.errorhandler(ValueError)
    def invalid(error):
        return jsonify(error=str(error)), 400

    @api.get('/api/cloud/manifest')
    def manifest():
        with lock:
            hashes.update(json.loads(cache_file.read_text()) if cache_file.exists() else {})
            tracks = []
            for file in sorted(library.rglob('*')):
                if not file.is_file() or file.suffix.lower() not in AUDIO:
                    continue
                path = file.relative_to(library).as_posix()
                try:
                    target(path)
                except ValueError:
                    continue
                signature = [file.stat().st_size, file.stat().st_mtime_ns, file.stat().st_ino]
                cached = hashes.get(path, {})
                key = cached.get('hash') if cached.get('signature') == signature else None
                if key is None and compat():
                    key = compat().known_hash(path, signature)
                key = key or digest(file)
                hashes[path] = {'signature': signature, 'hash': key}
                tracks.append({'path': path, 'hash': key, 'size': file.stat().st_size,
                               'url': '/api/cloud/blob/' + key})
            atomic(cache_file, hashes)
            revision = hashlib.sha256(json.dumps(tracks, sort_keys=True).encode()).hexdigest()
            return jsonify(revision=revision, tracks=tracks, folders=sorted({t['path'].split('/')[0] for t in tracks})), 200, {'Cache-Control': 'no-store'}

    @api.get('/api/cloud/blob/<key>')
    def blob(key):
        if len(key) != 64 or any(c not in '0123456789abcdef' for c in key):
            return jsonify(error='Audio no encontrado.'), 404
        with lock:
            file = blobs / key
            if not file.is_file():
                file = None
                hashes.update(json.loads(cache_file.read_text()) if cache_file.exists() else {})
                for relative, cached in hashes.items():
                    if cached['hash'] == key:
                        candidate = target(relative)
                        if candidate.is_file() and digest(candidate) == key:
                            file = candidate
                            break
                if file is None:
                    return jsonify(error='El audio ha cambiado. Actualiza de nuevo.'), 409
            return send_file(file, mimetype='application/octet-stream', conditional=True)

    @api.post('/api/cloud/upload')
    def begin():
        identifier = uuid.uuid4().hex
        atomic(journals / (identifier + '.json'), {'id': identifier, 'created': time.time(), 'status': 'uploading', 'files': {}, 'expected': {}})
        return jsonify(id=identifier)

    @api.put('/api/cloud/upload/<identifier>')
    def upload(identifier):
        path = request.args.get('path')
        target(path)
        with lock:
            journal, value = operation(identifier)
            if value['status'] != 'uploading' or time.time() - value['created'] > 86400:
                return jsonify(error='La subida ha caducado.'), 409
            # Limit individual uploads without loading audio into memory.
            temp = cloud / ('upload-' + uuid.uuid4().hex)
            try:
                size = 0
                with temp.open('wb') as out:
                    while True:
                        chunk = request.stream.read(1024 * 1024)
                        if not chunk:
                            break
                        size += len(chunk)
                        if size > 512 * 1024 * 1024:
                            return jsonify(error='El archivo supera 512 MB.'), 413
                        if shutil.disk_usage(cloud).free < len(chunk) + 50 * 1024 * 1024:
                            return jsonify(error='El servidor no tiene espacio suficiente para esta subida.'), 507
                        out.write(chunk)
                if size == 0:
                    raise ValueError('Archivo vacío.')
                key = digest(temp)
                if not (blobs / key).exists():
                    os.replace(temp, blobs / key)
                value['files'][path] = key
                value['expected'].setdefault(path, current(path))
                atomic(journal, value)
                return jsonify(hash=key)
            finally:
                temp.unlink(missing_ok=True)

    @api.post('/api/cloud/upload/<identifier>/commit')
    def finish(identifier):
        with lock:
            journal, value = operation(identifier)
            if value['status'] == 'finished':
                return jsonify(value['result'])
            if value['status'] != 'uploading' or not value['files'] or time.time() - value['created'] > 86400:
                return jsonify(error='Subida incompleta o caducada.'), 409
            if any(current(p) not in (value['expected'][p], key) for p, key in value['files'].items()):
                return jsonify(error='Otra plataforma ha actualizado esta carpeta. Vuelve a subirla.'), 409
            result = commit(value['files'])
            value.update(status='finished', result=result)
            atomic(journal, value)
            return jsonify(result)

    @api.get('/api/cloud/history')
    def history():
        with lock:
            values = [json.loads(p.read_text()) for p in journals.glob('*.json')]
            return jsonify([{'id': v['id'], 'expires': v['expires'], 'changed': len(v['after'])}
                            for v in sorted(values, key=lambda v: v['created'], reverse=True)
                            if v['status'] == 'committed' and v['expires'] > time.time()]), 200, {'Cache-Control': 'no-store'}

    @api.post('/api/cloud/undo/<identifier>')
    def undo(identifier):
        with lock:
            journal, value = operation(identifier)
            if value['status'] == 'undone':
                return jsonify(ok=True)
            if value['status'] != 'committed' or time.time() > value['expires']:
                return jsonify(error='El plazo de 30 minutos ha terminado.'), 409
            if any(current(p) != key for p, key in value['after'].items()):
                return jsonify(error='Hay cambios posteriores. No se pueden sobrescribir al deshacer.'), 409
            # A second journal makes undo itself recoverable after a crash.
            commit(value['before'])
            if 'relocation' in value:
                source, destination = value['relocation']
                with stats_lock:
                    stats_file = base / 'play_stats.json'
                    stats = json.loads(stats_file.read_text()) if stats_file.exists() else {}
                    if destination in stats:
                        stats[source] = dict(stats[destination])
                        atomic(stats_file, stats)
                    aliases = json.loads(aliases_file.read_text()) if aliases_file.exists() else {}
                    aliases.pop(source, None)
                    aliases[destination] = source
                    atomic(aliases_file, aliases)
            value['status'] = 'undone' 
            atomic(journal, value)
            return jsonify(ok=True)

    @api.post('/api/cloud/relocate')
    def relocate():
        data = request.get_json(silent=True) or {}
        source = data.get('track')
        file = target(source)
        folder = data.get('folder')
        dest = target(folder, audio=False)
        if not file.is_file() or not dest.is_dir():
            raise ValueError('Canción o carpeta no encontrada.')
        destination = folder + '/' + file.name
        with lock, stats_lock:
            if destination == source:
                return jsonify(path=source, changed=0)
            if target(destination).exists():
                return jsonify(error='Ya existe una canción con ese nombre en el destino.'), 409
            result = commit({source: None, destination: store(file)})
            # Keep both heart aliases so reverting the file move preserves likes.
            stats_file = base / 'play_stats.json'
            stats = json.loads(stats_file.read_text()) if stats_file.exists() else {}
            if source in stats:
                stats[destination] = dict(stats[source])
                atomic(stats_file, stats)
            aliases = json.loads(aliases_file.read_text()) if aliases_file.exists() else {}
            aliases.pop(destination, None)
            aliases[source] = destination
            atomic(aliases_file, aliases)
            journal, value = operation(result['id'])
            value['relocation'] = [source, destination]
            atomic(journal, value)
            return jsonify(path=destination, **result)

    relay_file = cloud / 'relay.json'

    def relay_denied(publish=False, read=False):
        name = 'RELAY_PUBLISH_TOKEN' if publish else 'RELAY_READ_TOKEN' if read else 'RELAY_TOKEN'
        token = os.environ.get(name, '').strip()
        env = base / '.env'
        if not token and env.exists():
            for line in env.read_text().splitlines():
                key, _, value = line.partition('=')
                if key.strip() == name:
                    token = value.strip().strip('"\'')
        if not token:
            return jsonify(error='not_found'), 404
        if not hmac.compare_digest(request.headers.get('X-Relay-Token', '').encode(), token.encode()):
            return jsonify(error='unauthorized'), 401
        return None

    def relay_items(now):
        items = json.loads(relay_file.read_text()) if relay_file.exists() else []
        return [i for i in items if now - i['received'] < RELAY_TTL]

    def relay_size(item):
        return len(json.dumps(item, ensure_ascii=False).encode())

    @api.post('/api/relay/errors')
    def relay_post():
        if denied := relay_denied():
            return denied
        if (request.content_length or 0) > RELAY_ITEM_MAX or len(raw := request.stream.read(RELAY_ITEM_MAX + 1)) > RELAY_ITEM_MAX:
            return jsonify(error='El error supera 256 KB.'), 413
        try:
            data = json.loads(raw)
        except ValueError:
            data = None
        if not isinstance(data, dict) or not all(isinstance(data.get(k), str) and data[k].strip() for k in ('title', 'message')):
            raise ValueError('Faltan title o message.')
        now = time.time()
        item = {'id': str(uuid.uuid4()), 'received': now, 'payload': {k: data[k] for k in RELAY_FIELDS if k in data}}
        with lock:
            items = relay_items(now)
            if len(items) >= RELAY_MAX_ITEMS or sum(map(relay_size, items)) + relay_size(item) > RELAY_MAX_BYTES:
                atomic(relay_file, items)
                return jsonify(error='El buzón está lleno.'), 429
            atomic(relay_file, items + [item])
        return jsonify(id=item['id']), 201

    @api.get('/api/relay/errors')
    def relay_peek():
        if denied := relay_denied(read=True):
            return denied
        with lock:
            return jsonify(items=relay_items(time.time())), 200, {'Cache-Control': 'no-store'}

    @api.post('/api/relay/errors/ack')
    def relay_ack():
        if denied := relay_denied(read=True):
            return denied
        ids = (request.get_json(silent=True) or {}).get('ids')
        if not isinstance(ids, list):
            raise ValueError('Faltan ids.')
        with lock:
            items = relay_items(time.time())
            kept = [i for i in items if i['id'] not in ids]
            atomic(relay_file, kept)
        return jsonify(removed=len(items) - len(kept))

    updates_file = cloud / 'relay-updates.json'
    NO_STORE = {'Cache-Control': 'no-store'}

    def updates_state():
        return json.loads(updates_file.read_text()) if updates_file.exists() else []

    def read_limited(limit):
        # None si el cuerpo supera el límite; nunca se lee más de limit + 1 bytes.
        if (request.content_length or 0) > limit or len(raw := request.stream.read(limit + 1)) > limit:
            return None
        try:
            return json.loads(raw)
        except ValueError:
            return False

    def valid_ids(value, key='ids'):
        ids = value.get(key) if isinstance(value, dict) else None
        return ids if isinstance(ids, list) and len(ids) <= UPDATE_MAX_IDS and all(isinstance(i, str) and 1 <= len(i) <= UPDATE_ID_MAX for i in ids) else None

    def reply(status, **body):
        return jsonify(**body), status, NO_STORE

    @api.put('/api/relay/updates')
    def updates_put():
        if denied := relay_denied(publish=True):
            return denied
        data = read_limited(UPDATE_PUT_MAX)
        if data is None:
            return reply(413, error='El cuerpo supera 64 KB.')
        items = data.get('updates') if isinstance(data, dict) and set(data) == {'updates'} else None
        if not isinstance(items, list) or len(items) > UPDATE_MAX_ITEMS:
            return reply(400, error='updates inválido.')
        clean = []
        for item in items:
            if not isinstance(item, dict) or not set(item) <= UPDATE_FIELDS or not {'id', 'title', 'message'} <= set(item) \
                    or not all(isinstance(v, str) and len(v) <= UPDATE_LIMITS[k] for k, v in item.items()) or not item['id']:
                return reply(400, error='Aviso inválido.')
            clean.append(dict(item))
        with lock:
            acked = {i['id']: i['ack'] for i in updates_state() if i.get('ack')}
            atomic(updates_file, [dict(i, **({'ack': acked[i['id']]} if i['id'] in acked else {})) for i in clean])
        return reply(200, count=len(clean))

    @api.get('/api/relay/updates')
    def updates_get():
        if denied := relay_denied():
            return denied
        with lock:
            return reply(200, updates=[i for i in updates_state() if not i.get('ack')])

    @api.post('/api/relay/updates/ack')
    def updates_ack():
        if denied := relay_denied():
            return denied
        data = read_limited(UPDATE_ACK_MAX)
        if data is None:
            return reply(413, error='El cuerpo supera 8 KB.')
        ids = valid_ids(data)
        if not ids:
            return reply(400, error='ids inválido.')
        with lock:
            items, accepted = updates_state(), 0
            for item in items:
                if item['id'] in ids and not item.get('ack'):
                    item['ack'] = 'pending'; accepted += 1
            if accepted:
                atomic(updates_file, items)
        return reply(200, accepted=accepted)

    @api.get('/api/relay/updates/acks')
    def updates_acks():
        if denied := relay_denied(publish=True):
            return denied
        with lock:
            return reply(200, acks=[{'id': i['id']} for i in updates_state() if i.get('ack') == 'pending'])

    @api.post('/api/relay/updates/acks/confirm')
    def updates_confirm():
        if denied := relay_denied(publish=True):
            return denied
        data = read_limited(UPDATE_ACK_MAX)
        if data is None:
            return reply(413, error='El cuerpo supera 8 KB.')
        forwarded, rejected = valid_ids(data, 'forwarded'), valid_ids(data, 'rejected')
        if forwarded is None or rejected is None:
            return reply(400, error='forwarded o rejected inválido.')
        with lock:
            items = updates_state()
            for item in items:
                if item.get('ack') == 'pending':
                    if item['id'] in forwarded: item['ack'] = 'forwarded'
                    elif item['id'] in rejected: item['ack'] = 'rejected'
            atomic(updates_file, items)
        return reply(200, ok=True)

    app.register_blueprint(api)
    return canonical
