"""Sirve app.py en un puerto libre con WAVE_BASE_DIR temporal. Lo lanza backend.cjs.

stdout: una línea JSON {port, code, token} para backend.cjs. Los logs van a stderr.
"""
import json
import logging
import os
import sys
import threading
from pathlib import Path

if not os.environ.get("WAVE_BASE_DIR"):
    raise SystemExit("backend.py necesita WAVE_BASE_DIR: lánzalo con wave_start")

# stdout queda reservado para la línea de arranque; los print() de la app van con los logs.
channel, sys.stdout = sys.stdout, sys.stderr
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from werkzeug.serving import make_server

from app import app

store = app.extensions["wave_auth"]
server = make_server("127.0.0.1", 0, app, threaded=True)
# Un código para la app y un dispositivo ya dado de alta para wave_api.
token = store.enroll(store.new_code(), "wave-mcp")[1]
print(json.dumps({"port": server.server_port, "code": store.new_code(), "token": token}), file=channel, flush=True)


def exit_with_parent():
    sys.stdin.read()
    os._exit(0)


threading.Thread(target=exit_with_parent, daemon=True).start()
server.serve_forever()
