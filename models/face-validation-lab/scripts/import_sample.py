import argparse
import json
import os
import re
import sys
from pathlib import Path
from datetime import datetime, timezone
from uuid import uuid4

from PIL import Image

LAB_DIR = Path(__file__).resolve().parents[1]
SAMPLES_DIR = LAB_DIR / "private_samples"
MANIFEST = LAB_DIR / "sample_manifest.json"
MODEL_DIR = LAB_DIR.parent / "face-verification"

sys.path.insert(0, str(MODEL_DIR))
from face_pipeline import YuNetDetector

def main():
    parser = argparse.ArgumentParser(description="Import a consented face-validation sample")
    parser.add_argument("--person-id", required=True, help="Anonymous ID, e.g. person_001")
    parser.add_argument("--image", required=True, help="Local source image path")
    args = parser.parse_args()

    if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", args.person_id):
        raise SystemExit("ERROR: Use an anonymous ID containing only letters, numbers, _ or -.")

    source = Path(args.image).expanduser().resolve()
    if not source.is_file():
        raise SystemExit("ERROR: Source image does not exist.")

    if source.stat().st_size > 15 * 1024 * 1024:
        raise SystemExit("ERROR: Image exceeds the 15 MB limit.")

    print("\nFACE VALIDATION LAB — CONSENT")
    print("Only import a person's photo if they have freely agreed to this test.")
    print("The photo will remain locally on this device.")
    print("The sample can be deleted later by removing its participant folder.")
    consent = input("Has this person explicitly consented to this validation? Type YES: ")
    if consent.strip() != "YES":
        raise SystemExit("Import cancelled. No sample was saved.")

    try:
        with Image.open(source) as opened:
            opened.verify()
        with Image.open(source) as opened:
            image = opened.convert("RGB")
    except Exception as exc:
        raise SystemExit(f"ERROR: Invalid or unsupported image: {exc}")

    print("Checking face count with YuNet...")
    detector = YuNetDetector()
    faces = detector.detect(image)

    if len(faces) != 1:
        raise SystemExit(f"IMPORT REJECTED: Expected exactly one face; detected {len(faces)}.")

    # Validate the existing manifest before saving another photograph.
    records = []
    if MANIFEST.exists():
        try:
            records = json.loads(MANIFEST.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise SystemExit(f"ERROR: Cannot read sample manifest: {exc}")

    if not isinstance(records, list):
        raise SystemExit("ERROR: Sample manifest must contain a JSON list.")

    seen_sample_ids = set()
    for index, record in enumerate(records, 1):
        if not isinstance(record, dict):
            raise SystemExit(f"ERROR: Invalid manifest record at position {index}.")
        existing_id = record.get("sample_id")
        if not isinstance(existing_id, str) or not existing_id:
            raise SystemExit(f"ERROR: Invalid sample ID at position {index}.")
        if existing_id in seen_sample_ids:
            raise SystemExit("ERROR: Duplicate sample ID in existing manifest.")
        seen_sample_ids.add(existing_id)

    person_dir = SAMPLES_DIR / args.person_id
    person_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(person_dir, 0o700)

    sample_id = uuid4().hex[:12]
    while sample_id in seen_sample_ids:
        sample_id = uuid4().hex[:12]

    destination = person_dir / f"{sample_id}.jpg"

    image.save(destination, format="JPEG", quality=95)
    os.chmod(destination, 0o600)

    records.append({
        "person_id": args.person_id,
        "sample_id": sample_id,
        "file": f"private_samples/{args.person_id}/{sample_id}.jpg",
        "consent_confirmed": True,
        "consent_recorded_at": datetime.now(timezone.utc).isoformat(),
        "consent_version": "1.0",
        "face_count": 1,
        "image_width": image.width,
        "image_height": image.height
    })

    temporary = MANIFEST.with_suffix(".tmp")
    try:
        with temporary.open("w", encoding="utf-8") as handle:
            os.chmod(temporary, 0o600)
            json.dump(records, handle, indent=2)
            handle.flush()
            os.fsync(handle.fileno())

        os.chmod(temporary, 0o600)
        temporary.replace(MANIFEST)

    except Exception as exc:
        temporary.unlink(missing_ok=True)
        destination.unlink(missing_ok=True)
        raise SystemExit(f"ERROR: Manifest update failed; new image cleaned up: {exc}")

    print("\nSAMPLE IMPORT: PASS")
    print("Participant:", args.person_id)
    print("Sample ID:", sample_id)
    print("Image size:", image.size)
    print("Saved locally:", destination)
    print("Face embeddings were not saved.")

if __name__ == "__main__":
    main()
