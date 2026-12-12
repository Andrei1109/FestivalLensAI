"""Read a normalized image from stdin and return YuNet/SFace embeddings as JSON (FACE_PROVIDER=opencv).

Usage: python face-embeddings.py <yunet.onnx> <sface.onnx> < image.jpg
The detection logic lives in api/_face_core.py, shared with the Vercel function (FACE_PROVIDER=remote).
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "api"))

from _face_core import embed  # noqa: E402

print(json.dumps(embed(sys.stdin.buffer.read(), sys.argv[1], sys.argv[2]), allow_nan=False))
