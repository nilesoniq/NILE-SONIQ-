"""Train a NileSoniq score-calibration candidate from human-confirmed reviews.

This learns to interpret recorded AIGM component scores. It does not fine-tune
the underlying AIGM models and never promotes or deploys a candidate.
"""
from __future__ import annotations
import argparse, json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any
import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

LABELS = ("human_created", "ai_assisted", "ai_generated")
SPLITS = ("train", "validation", "test")
SCHEMA = "nilesoniq-score-dataset/1.0"
MIN_TRAIN_PER_CLASS = 10
MIN_EVAL_PER_CLASS = 3

class DatasetError(ValueError):
    pass

def load_and_validate(path: str | Path) -> tuple[list[dict[str, Any]], list[str]]:
    try:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:
        raise DatasetError(f"Could not read dataset JSON: {exc}") from exc
    if payload.get("schema_version") != SCHEMA:
        raise DatasetError("Unsupported score-dataset schema version.")
    rows = payload.get("examples")
    if not isinstance(rows, list) or not rows:
        raise DatasetError("Dataset has no examples.")
    required = ("song_id", "artist_id", "consent", "consent_date",
                "human_review_status", "label", "split", "model_scores")
    seen, artist_splits = set(), defaultdict(set)
    feature_names = None
    normalized = []
    for index, row in enumerate(rows):
        missing = [key for key in required if row.get(key) in (None, "")]
        if missing:
            raise DatasetError(f"Example {index} missing fields: {', '.join(missing)}")
        if row["consent"] is not True or not row["consent_date"]:
            raise DatasetError(f"Example {index} lacks dated training consent.")
        if row["human_review_status"] != "confirmed":
            raise DatasetError(f"Example {index} is not human-confirmed.")
        if row["label"] not in LABELS:
            raise DatasetError(f"Example {index} has unsupported label.")
        if row["split"] not in SPLITS:
            raise DatasetError(f"Example {index} has unsupported split.")
        song_id, artist_id = str(row["song_id"]), str(row["artist_id"])
        if song_id in seen:
            raise DatasetError(f"Duplicate song ID: {song_id}")
        seen.add(song_id)
        artist_splits[artist_id].add(row["split"])
        scores = row["model_scores"]
        if not isinstance(scores, dict) or not scores:
            raise DatasetError(f"Example {index} has no component model scores.")
        names = sorted(scores)
        if feature_names is None:
            feature_names = names
        elif names != feature_names:
            raise DatasetError("Every example must contain the same model score fields.")
        clean = {}
        for name in names:
            value = scores[name]
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise DatasetError(f"Example {index} has a non-numeric score.")
            number = float(value)
            if not np.isfinite(number) or not 0 <= number <= 1:
                raise DatasetError(f"Example {index} has a score outside 0..1.")
            clean[name] = number
        normalized.append({**row, "song_id": song_id, "artist_id": artist_id, "model_scores": clean})
    if any(len(splits) != 1 for splits in artist_splits.values()):
        raise DatasetError("Artist leakage detected: each artist must belong to exactly one split.")
    for split in SPLITS:
        counts = Counter(r["label"] for r in normalized if r["split"] == split)
        for label in LABELS:
            minimum = MIN_TRAIN_PER_CLASS if split == "train" else MIN_EVAL_PER_CLASS
            if counts[label] < minimum:
                raise DatasetError(f"{split} needs at least {minimum} examples for {label}; found {counts[label]}.")
    return normalized, feature_names or []

def arrays(rows, feature_names):
    x = np.asarray([[r["model_scores"][name] for name in feature_names] for r in rows], dtype=float)
    y = np.asarray([r["label"] for r in rows], dtype=str)
    return x, y

def train_candidate(dataset_path: str | Path, output_dir: str | Path) -> dict[str, Any]:
    rows, feature_names = load_and_validate(dataset_path)
    groups = {split: [r for r in rows if r["split"] == split] for split in SPLITS}
    x_train, y_train = arrays(groups["train"], feature_names)
    x_val, y_val = arrays(groups["validation"], feature_names)
    x_test, y_test = arrays(groups["test"], feature_names)
    model = Pipeline([
        ("scale", StandardScaler()),
        ("classifier", LogisticRegression(max_iter=2000, class_weight="balanced", random_state=42))
    ])
    model.fit(x_train, y_train)
    val_pred, test_pred = model.predict(x_val), model.predict(x_test)
    precision, recall, f1, support = precision_recall_fscore_support(
        y_test, test_pred, labels=list(LABELS), zero_division=0)
    metrics = {
        "candidate_type": "score_calibration_only",
        "training_scope": "AIGM component-score interpretation; base detector weights unchanged",
        "labels": list(LABELS), "features": feature_names,
        "counts": {s: dict(Counter(r["label"] for r in groups[s])) for s in SPLITS},
        "artist_counts": {s: len({r["artist_id"] for r in groups[s]}) for s in SPLITS},
        "validation": {"accuracy": round(float(accuracy_score(y_val, val_pred)), 4),
                       "macro_f1": round(float(f1_score(y_val, val_pred, average="macro")), 4)},
        "test": {
            "accuracy": round(float(accuracy_score(y_test, test_pred)), 4),
            "macro_f1": round(float(f1_score(y_test, test_pred, average="macro")), 4),
            "confusion_matrix_labels": list(LABELS),
            "confusion_matrix": confusion_matrix(y_test, test_pred, labels=list(LABELS)).tolist(),
            "per_class": {label: {"precision": round(float(precision[i]), 4),
                                  "recall": round(float(recall[i]), 4),
                                  "f1": round(float(f1[i]), 4), "support": int(support[i])}
                          for i, label in enumerate(LABELS)}
        },
        "promotion": "not_promoted", "automatic_deployment": False
    }
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "feature_names": feature_names, "labels": list(LABELS),
                 "candidate_type": "score_calibration_only"},
                out / "nilesoniq-aigm-score-calibrator.joblib")
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2, sort_keys=True), encoding="utf-8")
    return metrics

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()
    print(json.dumps(train_candidate(args.dataset, args.output_dir), indent=2, sort_keys=True))

if __name__ == "__main__":
    main()
