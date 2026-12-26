"""Convert the Cloudflare admin export into a strict score-calibration dataset.

Only dated-consent, confirmed, non-disputed audio reviews with component scores
are included. This does not download media or alter the detector.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

LABEL_MAP = {
    "human_created": "human_created",
    "ai_assisted": "ai_assisted",
    "fully_ai_generated": "ai_generated",
    "ai_generated": "ai_generated",
}
SCHEMA = "nilesoniq-score-dataset/1.0"


class ExportError(ValueError):
    pass


def _parse_report(value, row_index):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except Exception as exc:
            raise ExportError(f"Export row {row_index} has invalid screening report JSON.") from exc
    if not isinstance(value, dict):
        raise ExportError(f"Export row {row_index} has no screening report object.")
    audio = value.get("audio")
    scores = audio.get("model_scores") if isinstance(audio, dict) else None
    if not isinstance(scores, dict) or not scores:
        raise ExportError(
            f"Export row {row_index} has no audio.model_scores; "
            "the detector report must expose per-model scores before calibration."
        )
    clean = {}
    for name, raw in scores.items():
        if not isinstance(name, str) or not name.strip():
            raise ExportError(f"Export row {row_index} has an invalid model score name.")
        if isinstance(raw, bool) or not isinstance(raw, (int, float)):
            raise ExportError(f"Export row {row_index} has a non-numeric component score.")
        number = float(raw)
        if not 0 <= number <= 1:
            raise ExportError(f"Export row {row_index} has a component score outside 0..1.")
        clean[name] = number
    return clean


def artist_split(artist_id: str) -> str:
    """Stable artist-level 70/15/15 split; every song by an artist stays together."""
    bucket = int(hashlib.sha256(artist_id.encode("utf-8")).hexdigest()[:8], 16) % 100
    if bucket < 70:
        return "train"
    if bucket < 85:
        return "validation"
    return "test"


def convert_export(payload: dict) -> dict:
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise ExportError("Expected the Cloudflare export response with a data array.")
    examples, excluded = [], Counter()
    for index, row in enumerate(payload["data"]):
        if not isinstance(row, dict):
            excluded["invalid_row"] += 1
            continue
        label_raw = row.get("audio_label")
        label = LABEL_MAP.get(str(label_raw or "").strip().lower())
        if not label:
            excluded["no_supported_audio_label"] += 1
            continue
        if row.get("ai_training_consent") not in (1, True):
            excluded["no_training_consent"] += 1
            continue
        consent_date = row.get("ai_training_consent_at")
        if not consent_date:
            excluded["no_dated_consent"] += 1
            continue
        if row.get("ai_admin_review_confidence") != "confirmed" or not row.get("ai_admin_reviewed_at"):
            excluded["review_not_confirmed"] += 1
            continue
        if row.get("ai_artist_dispute_status") not in ("none", "resolved"):
            excluded["dispute_not_resolved"] += 1
            continue
        if not row.get("ai_screening_report_json"):
            excluded["missing_screening_report"] += 1
            continue
        artist_id = str(row.get("artist_id") or "").strip()
        song_id = str(row.get("id") or "").strip()
        if not artist_id or not song_id:
            raise ExportError(f"Eligible export row {index} is missing song or artist ID.")
        scores = _parse_report(row["ai_screening_report_json"], index)
        examples.append({
            "song_id": song_id,
            "artist_id": artist_id,
            "consent": True,
            "consent_date": str(consent_date),
            "human_review_status": "confirmed",
            "label": label,
            "split": artist_split(artist_id),
            "model_scores": scores,
        })
    if not examples:
        raise ExportError("No eligible audio examples with component model scores were found.")
    feature_sets = {tuple(sorted(item["model_scores"])) for item in examples}
    if len(feature_sets) != 1:
        raise ExportError("Eligible reports use inconsistent component model score fields.")
    ids = [item["song_id"] for item in examples]
    if len(ids) != len(set(ids)):
        raise ExportError("Duplicate song IDs found in the export.")
    return {
        "schema_version": SCHEMA,
        "dataset_version": str(payload.get("dataset_version") or "nilesoniq-gold-v1"),
        "source": "Cloudflare admin AI-training export",
        "split_method": "sha256_artist_70_15_15_v1",
        "examples": examples,
        "conversion_summary": {
            "included": len(examples),
            "excluded": dict(excluded),
            "counts_by_split_and_label": {
                split: dict(Counter(x["label"] for x in examples if x["split"] == split))
                for split in ("train", "validation", "test")
            },
            "feature_names": sorted(next(iter(feature_sets))),
            "training_started": False,
            "candidate_promoted": False,
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, help="Cloudflare export JSON")
    parser.add_argument("--output", required=True, help="Destination dataset JSON")
    args = parser.parse_args()
    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    dataset = convert_export(payload)
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_text(json.dumps(dataset, indent=2), encoding="utf-8")
    print(json.dumps(dataset["conversion_summary"], indent=2))


if __name__ == "__main__":
    main()
