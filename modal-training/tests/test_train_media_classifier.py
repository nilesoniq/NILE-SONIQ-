import json
import tempfile
import unittest
from pathlib import Path

from train_media_classifier import DATASET_SCHEMA, MediaDatasetError, load_dataset


class MediaClassifierDatasetTests(unittest.TestCase):
    def _dataset(self):
        examples = []
        for split, count in (("train", 10), ("validation", 3), ("test", 3)):
            for label_index, label in enumerate(("human_created", "ai_assisted", "ai_generated")):
                for i in range(count):
                    artist = f"{split}-{label}-{i}"
                    examples.append({
                        "song_id": f"{artist}-song",
                        "artist_id": artist,
                        "consent": True,
                        "consent_date": "2026-12-01",
                        "human_review_status": "confirmed",
                        "label": label,
                        "split": split,
                        "feature_schema": "nilesoniq-audio-features/1.0",
                        "features": {"spectral_centroid_mean": float(label_index + i / 100),
                                     "spectral_flatness_mean": float(label_index / 10 + i / 1000)},
                    })
        return {"schema_version": DATASET_SCHEMA, "modality": "audio", "examples": examples}

    def test_accepts_confirmed_artist_held_out_dataset(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dataset.json"
            path.write_text(json.dumps(self._dataset()), encoding="utf-8")
            rows, names = load_dataset(path, "audio")
            self.assertEqual(len(rows), 48)
            self.assertEqual(names, ["spectral_centroid_mean", "spectral_flatness_mean"])

    def test_rejects_artist_leakage(self):
        payload = self._dataset()
        payload["examples"][0]["artist_id"] = payload["examples"][30]["artist_id"]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dataset.json"
            path.write_text(json.dumps(payload), encoding="utf-8")
            with self.assertRaisesRegex(MediaDatasetError, "Artist leakage"):
                load_dataset(path, "audio")

    def test_rejects_unconfirmed_labels(self):
        payload = self._dataset()
        payload["examples"][0]["human_review_status"] = "pending"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dataset.json"
            path.write_text(json.dumps(payload), encoding="utf-8")
            with self.assertRaisesRegex(MediaDatasetError, "human-confirmed"):
                load_dataset(path, "audio")


if __name__ == "__main__":
    unittest.main()
