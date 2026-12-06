import csv
import json
import os
import sys
from datetime import datetime, timezone
from itertools import combinations
from pathlib import Path

from PIL import Image

LAB_DIR = Path(__file__).resolve().parents[1]
SAMPLES_DIR = (LAB_DIR / "private_samples").resolve()
MANIFEST = LAB_DIR / "sample_manifest.json"
REPORTS_DIR = LAB_DIR / "reports"

MODEL_DIR = LAB_DIR.parent / "face-verification"
sys.path.insert(0, str(MODEL_DIR))

from face_pipeline import YuNetDetector, SFaceRecognizer, align_face


def load_samples():
    if not MANIFEST.is_file():
        raise SystemExit("ERROR: No sample manifest found.")

    records = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if not isinstance(records, list):
        raise SystemExit("ERROR: Invalid sample manifest.")

    samples = []
    seen = set()

    for record in records:
        if record.get("consent_confirmed") is not True:
            continue

        relative = Path(record["file"])
        path = (LAB_DIR / relative).resolve()

        if not path.is_relative_to(SAMPLES_DIR):
            raise SystemExit("ERROR: Sample path escapes private sample directory.")

        if not path.is_file():
            raise SystemExit(f"ERROR: Missing sample file: {path.name}")

        if path.stat().st_size > 15 * 1024 * 1024:
            raise SystemExit("ERROR: Sample exceeds the 15 MB limit.")

        key = (record["person_id"], record["sample_id"])
        if key in seen:
            raise SystemExit("ERROR: Duplicate sample entry.")
        seen.add(key)

        samples.append({
            "person_id": record["person_id"],
            "sample_id": record["sample_id"],
            "path": path
        })

    if len(samples) < 2:
        raise SystemExit("ERROR: At least two consented samples are required.")

    return samples


def main():
    samples = load_samples()
    print("CONSENTED SAMPLES:", len(samples))

    detector = YuNetDetector()
    recognizer = SFaceRecognizer()
    embeddings = []

    for index, sample in enumerate(samples, 1):
        print(f"Processing sample {index}/{len(samples)}...")

        try:
            with Image.open(sample["path"]) as opened:
                image = opened.convert("RGB")
        except Exception as exc:
            raise SystemExit(f"ERROR: Cannot read sample {sample['sample_id']}: {exc}")

        faces = detector.detect(image)
        if len(faces) != 1:
            raise SystemExit(
                f"ERROR: Sample {sample['sample_id']} has {len(faces)} detected faces; "
                "exactly one is required."
            )

        aligned = align_face(image, faces[0]["landmarks"])
        embedding = recognizer.embedding(aligned)

        embeddings.append(embedding)

    pair_results = []

    for (i, first), (j, second) in combinations(enumerate(samples), 2):
        score = float(
            recognizer.cosine_similarity(embeddings[i], embeddings[j])
        )

        pair_type = (
            "genuine"
            if first["person_id"] == second["person_id"]
            else "impostor"
        )

        pair_results.append({
            "pair_type": pair_type,
            "person_a": first["person_id"],
            "sample_a": first["sample_id"],
            "person_b": second["person_id"],
            "sample_b": second["sample_id"],
            "cosine_similarity": round(score, 6)
        })

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    report_path = REPORTS_DIR / f"pair_scores_{timestamp}.csv"

    with report_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(pair_results[0]))
        writer.writeheader()
        writer.writerows(pair_results)

    os.chmod(report_path, 0o600)

    genuine = [
        row["cosine_similarity"]
        for row in pair_results if row["pair_type"] == "genuine"
    ]
    impostor = [
        row["cosine_similarity"]
        for row in pair_results if row["pair_type"] == "impostor"
    ]

    print("\nPAIR EVALUATION RESULTS")
    print("Total pairs:", len(pair_results))
    print("Genuine pairs:", len(genuine))
    print("Impostor pairs:", len(impostor))

    if genuine:
        print("Genuine score range:", min(genuine), "to", max(genuine))
        print("Genuine mean:", round(sum(genuine) / len(genuine), 6))

    if impostor:
        print("Impostor score range:", min(impostor), "to", max(impostor))
        print("Impostor mean:", round(sum(impostor) / len(impostor), 6))
    else:
        print("IMPOSTOR TEST: NOT AVAILABLE")
        print("Add consented samples from another participant.")

    print("\nPRELIMINARY THRESHOLD ANALYSIS")
    if genuine and impostor:
        thresholds = [0.20, 0.30, 0.363, 0.40, 0.50, 0.60, 0.70]
        print("Acceptance rule: cosine similarity >= threshold")
        for threshold in thresholds:
            false_accepts = sum(score >= threshold for score in impostor)
            false_rejects = sum(score < threshold for score in genuine)

            far = false_accepts / len(impostor)
            frr = false_rejects / len(genuine)
            gar = 1.0 - frr

            print(
                f"Threshold {threshold:.3f} | "
                f"FAR {far:.3f} | FRR {frr:.3f} | GAR {gar:.3f}"
            )

        print("WARNING: Preliminary metrics only; dataset is too small")
        print("to establish a reliable recognition threshold.")
    else:
        print("FAR/FRR/GAR unavailable: both pair types are required.")

    print("\\nREPORT:", report_path)
    print("Embeddings were kept in memory only.")
    print("PAIR EVALUATION: COMPLETED")
    print("No identity decisions or attendance actions were made.")


if __name__ == "__main__":
    main()
