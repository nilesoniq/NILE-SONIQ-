"""Train isolated audio or artwork feature candidates from reviewed feature datasets.

Candidates are evaluated only; this script never promotes or deploys a model.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

LABELS = ("human_created", "ai_assisted", "ai_generated")
SPLITS = ("train", "validation", "test")
SCHEMAS = {
    "audio": "nilesoniq-audio-features/1.0",
    "artwork": "nilesoniq-artwork-features/1.0",
    "artwork_vision": "nilesoniq-artwork-vision-embedding/1.0",
}
DATASET_SCHEMA = "nilesoniq-media-feature-dataset/1.0"


class MediaDatasetError(ValueError):
    pass


def _feature_map(row: dict, modality: str) -> dict[str, float]:
    if modality == "artwork_vision":
        raw = row.get("embedding")
        if not isinstance(raw, list) or not raw:
            raise MediaDatasetError("Vision example has no embedding vector.")
        return {f"embedding_{i:04d}": float(v) for i, v in enumerate(raw)}
    raw = row.get("features")
    if not isinstance(raw, dict) or not raw:
        raise MediaDatasetError(f"{modality} example has no feature map.")
    return {str(k): float(v) for k, v in raw.items()}


def load_dataset(path: str | Path, modality: str):
    if modality not in SCHEMAS:
        raise MediaDatasetError("Unsupported modality.")
    try:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:
        raise MediaDatasetError(f"Could not read feature dataset: {exc}") from exc
    if payload.get("schema_version") != DATASET_SCHEMA or payload.get("modality") != modality:
        raise MediaDatasetError("Dataset schema or modality does not match the training request.")
    rows = payload.get("examples")
    if not isinstance(rows, list) or not rows:
        raise MediaDatasetError("Feature dataset has no examples.")

    seen, artist_splits, feature_names, clean_rows = set(), defaultdict(set), None, []
    for index, row in enumerate(rows):
        if row.get("feature_schema") != SCHEMAS[modality]:
            raise MediaDatasetError(f"Example {index} has an unsupported feature schema.")
        required = ("song_id", "artist_id", "consent", "consent_date", "human_review_status", "label", "split")
        missing = [key for key in required if row.get(key) in (None, "")]
        if missing:
            raise MediaDatasetError(f"Example {index} missing fields: {', '.join(missing)}")
        if row["consent"] is not True or row["human_review_status"] != "confirmed":
            raise MediaDatasetError(f"Example {index} is not consented and human-confirmed.")
        if row["label"] not in LABELS or row["split"] not in SPLITS:
            raise MediaDatasetError(f"Example {index} has an invalid label or split.")
        song_id, artist_id = str(row["song_id"]), str(row["artist_id"])
        if song_id in seen:
            raise MediaDatasetError(f"Duplicate song ID: {song_id}")
        seen.add(song_id)
        artist_splits[artist_id].add(row["split"])
        features = _feature_map(row, modality)
        names = sorted(features)
        if feature_names is None:
            feature_names = names
        elif names != feature_names:
            raise MediaDatasetError("Feature names/dimensions differ between examples.")
        values = [features[name] for name in names]
        if not np.isfinite(values).all():
            raise MediaDatasetError(f"Example {index} contains non-finite features.")
        clean_rows.append({**row, "song_id": song_id, "artist_id": artist_id, "_features": features})

    if any(len(splits) != 1 for splits in artist_splits.values()):
        raise MediaDatasetError("Artist leakage detected across dataset splits.")
    for split in SPLITS:
        counts = Counter(row["label"] for row in clean_rows if row["split"] == split)
        minimum = 10 if split == "train" else 3
        for label in LABELS:
            if counts[label] < minimum:
                raise MediaDatasetError(
                    f"{split} needs at least {minimum} examples for {label}; found {counts[label]}."
                )
    return clean_rows, feature_names or []


def train_candidate(dataset_path: str | Path, modality: str, output_dir: str | Path) -> dict:
    rows, names = load_dataset(dataset_path, modality)
    groups = {split: [r for r in rows if r["split"] == split] for split in SPLITS}

    def arrays(group):
        return (
            np.asarray([[row["_features"][name] for name in names] for row in group], dtype=np.float64),
            np.asarray([row["label"] for row in group], dtype=str),
        )

    x_train, y_train = arrays(groups["train"])
    x_val, y_val = arrays(groups["validation"])
    x_test, y_test = arrays(groups["test"])
    model = Pipeline([
        ("scale", StandardScaler()),
        ("classifier", LogisticRegression(max_iter=3000, class_weight="balanced", random_state=42)),
    ])
    model.fit(x_train, y_train)
    val_pred, test_pred = model.predict(x_val), model.predict(x_test)
    precision, recall, f1, support = precision_recall_fscore_support(
        y_test, test_pred, labels=list(LABELS), zero_division=0
    )
    metrics = {
        "candidate_type": f"{modality}_feature_classifier",
        "modality": modality,
        "feature_schema": SCHEMAS[modality],
        "features": names,
        "counts": {split: dict(Counter(r["label"] for r in groups[split])) for split in SPLITS},
        "artist_counts": {split: len({r["artist_id"] for r in groups[split]}) for split in SPLITS},
        "validation": {
            "accuracy": round(float(accuracy_score(y_val, val_pred)), 4),
            "macro_f1": round(float(f1_score(y_val, val_pred, average="macro")), 4),
        },
        "test": {
            "accuracy": round(float(accuracy_score(y_test, test_pred)), 4),
            "macro_f1": round(float(f1_score(y_test, test_pred, average="macro")), 4),
            "confusion_matrix_labels": list(LABELS),
            "confusion_matrix": confusion_matrix(y_test, test_pred, labels=list(LABELS)).tolist(),
            "per_class": {
                label: {
                    "precision": round(float(precision[i]), 4),
                    "recall": round(float(recall[i]), 4),
                    "f1": round(float(f1[i]), 4),
                    "support": int(support[i]),
                }
                for i, label in enumerate(LABELS)
            },
        },
        "promotion": "not_promoted",
        "automatic_deployment": False,
    }
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {"model": model, "feature_names": names, "labels": list(LABELS),
         "modality": modality, "feature_schema": SCHEMAS[modality]},
        output / f"nilesoniq-{modality}-candidate.joblib",
    )
    (output / "metrics.json").write_text(json.dumps(metrics, indent=2, sort_keys=True), encoding="utf-8")
    return metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--modality", choices=tuple(SCHEMAS), required=True)
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()
    print(json.dumps(train_candidate(args.dataset, args.modality, args.output_dir), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
