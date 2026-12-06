from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from io import BytesIO
import json
import os
import sys

from PIL import Image

LAB_DIR = Path(__file__).resolve().parent
PROJECT_DIR = LAB_DIR.parents[2]
FACE_DIR = PROJECT_DIR / "models" / "face-verification"

sys.path.insert(0, str(FACE_DIR))
sys.path.insert(0, str(LAB_DIR))

from face_pipeline import YuNetDetector
from tracker import TemporalFaceTracker

MAX_FRAME_BYTES = 1_500_000
ALLOWED_ORIGIN = "http://127.0.0.1:8765"

print("Loading YuNet model...")
DETECTOR = YuNetDetector()
print("YuNet model: READY")

TRACKER = TemporalFaceTracker(max_missed=5, history_size=30)
print("Temporal tracker: READY")

os.chdir(LAB_DIR)


class CameraHandler(SimpleHTTPRequestHandler):

    def log_message(self, format, *args):
        print("[LOCAL LAB]", format % args)

    def send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/detect":
            self.send_json(404, {"error": "Unknown endpoint"})
            return

        if self.headers.get("Origin") != ALLOWED_ORIGIN:
            self.send_json(403, {"error": "Origin not allowed"})
            return

        if self.headers.get("Content-Type", "").split(";")[0] != "image/jpeg":
            self.send_json(415, {"error": "JPEG frames only"})
            return

        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0

        if size <= 0 or size > MAX_FRAME_BYTES:
            self.send_json(413, {"error": "Invalid frame size"})
            return

        try:
            raw = self.rfile.read(size)

            if len(raw) != size:
                self.send_json(400, {"error": "Incomplete frame"})
                return

            with Image.open(BytesIO(raw)) as source:
                source.verify()

            with Image.open(BytesIO(raw)) as source:
                image = source.convert("RGB")

                if image.width * image.height > 2_000_000:
                    self.send_json(413, {"error": "Frame dimensions too large"})
                    return

                detections = DETECTOR.detect(image)

            tracked = TRACKER.update(detections)

            faces = [
                {
                    "track_id": face["track_id"],
                    "box": [
                        round(float(v), 1)
                        for v in face["box"]
                    ],
                    "landmarks": [
                        [round(float(point[0]), 1), round(float(point[1]), 1)]
                        for point in face["landmarks"]
                    ],
                    "score": round(float(face["score"]), 4),
                    "center": [
                        round(float(v), 1)
                        for v in face["center"]
                    ],
                    "frames_observed": face["frames_observed"],
                    "motion_pixels": face["motion_pixels"],
                    "missed_frames": face["missed_frames"]
                }
                for face in tracked
            ]

            self.send_json(200, {
                "status": "processed",
                "face_count": len(detections),
                "track_count": len(faces),
                "faces": faces,
                "tracking_enabled": True,
                "identity_checked": False,
                "liveness_verified": False,
                "frame_saved": False
            })

        except Exception as error:
            print("[DETECTION ERROR]", type(error).__name__)
            self.send_json(400, {"error": "Frame processing failed"})


if __name__ == "__main__":
    server = HTTPServer(("127.0.0.1", 8765), CameraHandler)

    print("CampusOS Liveness Lab - YuNet + Temporal Tracking")
    print("Local URL: http://127.0.0.1:8765/camera.html")
    print("Face tracking: ENABLED")
    print("Frame storage: DISABLED")
    print("Press CTRL+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        server.server_close()
