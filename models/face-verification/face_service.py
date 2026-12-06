import base64
import hashlib
import hmac
import io
import json
import os
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image, UnidentifiedImageError

from face_pipeline import YuNetDetector, SFaceRecognizer, align_face

HOST = "127.0.0.1"
PORT = int(os.environ.get("FACE_SERVICE_PORT", "8765"))
SECRET = os.environ.get("FACE_SERVICE_SECRET", "")
MAX_BODY = 4 * 1024 * 1024
MAX_PIXELS = 2_000_000
MAX_CLOCK_SKEW = 30

if len(SECRET) < 32:
    raise RuntimeError("FACE_SERVICE_SECRET must contain at least 32 characters")

detector = YuNetDetector()
recognizer = SFaceRecognizer()

used_nonces = {}
nonce_lock = threading.Lock()


def authenticate(headers, body):
    timestamp = headers.get("X-Service-Timestamp", "")
    nonce = headers.get("X-Service-Nonce", "")
    signature = headers.get("X-Service-Signature", "")

    if not timestamp.isdigit() or len(nonce) < 16 or len(nonce) > 128:
        return False

    if abs(int(time.time()) - int(timestamp)) > MAX_CLOCK_SKEW:
        return False

    message = timestamp.encode() + b"." + nonce.encode() + b"." + body
    expected = hmac.new(
        SECRET.encode(), message, hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(expected, signature):
        return False

    now = time.time()
    with nonce_lock:
        expired = [key for key, expiry in used_nonces.items() if expiry < now]
        for key in expired:
            used_nonces.pop(key, None)

        if nonce in used_nonces:
            return False

        used_nonces[nonce] = now + 120

    return True


class FaceHandler(BaseHTTPRequestHandler):
    server_version = "CampusOSFaceService/1.0"

    def send_json(self, status, payload):
        data = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {
                "success": True,
                "service": "CampusOS face inference",
                "yunet_loaded": True,
                "sface_loaded": True,
                "identity_verification": "available",
                "liveness_verification": "not_implemented",
                "attendance_marking": False
            })
        else:
            self.send_json(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/v1/face/embedding":
            self.send_json(404, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"error": "Invalid content length"})
            return

        if length <= 0 or length > MAX_BODY:
            self.send_json(413, {"error": "Request size not allowed"})
            return

        body = self.rfile.read(length)

        if not authenticate(self.headers, body):
            self.send_json(401, {"error": "Service authentication failed"})
            return

        try:
            payload = json.loads(body)
            encoded = payload.get("image_base64", "")

            if not isinstance(encoded, str) or not encoded:
                self.send_json(400, {"error": "Image is required"})
                return

            if len(encoded) > MAX_BODY * 2:
                self.send_json(413, {"error": "Image is too large"})
                return

            image_bytes = base64.b64decode(encoded, validate=True)

            if len(image_bytes) > MAX_BODY:
                self.send_json(413, {"error": "Image is too large"})
                return

            with Image.open(io.BytesIO(image_bytes)) as source:
                if source.format not in ("JPEG", "PNG"):
                    self.send_json(415, {"error": "Use JPEG or PNG"})
                    return

                if source.width * source.height > MAX_PIXELS:
                    self.send_json(413, {"error": "Image dimensions too large"})
                    return

                image = source.convert("RGB")

            faces = detector.detect(image)

            if len(faces) != 1:
                self.send_json(422, {
                    "success": False,
                    "error": "Exactly one face must be visible",
                    "face_count": len(faces)
                })
                return

            face = faces[0]
            aligned = align_face(image, face["landmarks"])
            embedding = np.asarray(
                recognizer.embedding(aligned), dtype=np.float32
            ).reshape(-1)

            if embedding.size != 128 or not np.isfinite(embedding).all():
                self.send_json(422, {"error": "Invalid face embedding"})
                return

            norm = float(np.linalg.norm(embedding))
            if norm < 1e-8:
                self.send_json(422, {"error": "Invalid face embedding"})
                return

            embedding = embedding / norm

            self.send_json(200, {
                "success": True,
                "embedding": embedding.tolist(),
                "embedding_dimensions": 128,
                "detection_score": float(face["score"]),
                "face_count": 1,
                "image_saved": False,
                "liveness_verified": False,
                "attendance_marked": False
            })

        except (ValueError, TypeError, KeyError, UnidentifiedImageError):
            self.send_json(400, {"error": "Invalid image request"})
        except Exception:
            self.send_json(500, {"error": "Face inference failed"})

    def log_message(self, format, *args):
        return


if __name__ == "__main__":
    print("CampusOS face inference service")
    print("YuNet and SFace models loaded")
    print("Listening on", HOST, PORT)
    print("Identity inference only; liveness and attendance are disabled")
    ThreadingHTTPServer((HOST, PORT), FaceHandler).serve_forever()
