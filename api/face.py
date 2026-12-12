"""Vercel Python function: POST /api/face with JPEG bytes, returns {"count", "vectors"}.

Used by FACE_PROVIDER=remote. Callers must send the shared secret in x-face-secret (FACE_SERVICE_SECRET).
The image and embeddings are never logged or stored here.
"""
import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler

# The Vercel runtime imports this file from /var/task, so api/ is not on the import path.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _face_core import embed  # noqa: E402

MAX_BYTES = 10 * 1024 * 1024


class handler(BaseHTTPRequestHandler):  # noqa: N801 (name required by the Vercel runtime)
    def _reply(self, status, body):
        payload = json.dumps(body, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):  # noqa: N802
        secret = os.environ.get("FACE_SERVICE_SECRET", "")
        given = self.headers.get("x-face-secret", "")
        if len(secret) < 32 or not hmac.compare_digest(secret.encode(), given.encode()):
            return self._reply(404, {"error": "not_found"})
        length = int(self.headers.get("content-length") or 0)
        if length <= 0 or length > MAX_BYTES:
            return self._reply(413, {"error": "invalid_size"})
        try:
            result = embed(self.rfile.read(length))
        except ValueError:
            return self._reply(422, {"error": "invalid_image"})
        return self._reply(200, result)

    def do_GET(self):  # noqa: N802
        return self._reply(404, {"error": "not_found"})
