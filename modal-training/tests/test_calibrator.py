import json, tempfile, unittest
from pathlib import Path
from train_calibrator import DatasetError, load_and_validate, train_candidate

def make_dataset():
    rows = []
    for split, artist_count, songs_per_artist in (("train", 4, 3), ("validation", 2, 2), ("test", 2, 2)):
        for index, label in enumerate(("human_created", "ai_assisted", "ai_generated")):
            for artist_no in range(artist_count):
                artist = f"{split}-{label}-{artist_no}"
                for song_no in range(songs_per_artist):
                    score = (0.12, 0.52, 0.90)[index]
                    rows.append({
                        "song_id": f"{artist}-{song_no}", "artist_id": artist,
                        "consent": True, "consent_date": "2026-12-01",
                        "human_review_status": "confirmed", "label": label, "split": split,
                        "model_scores": {"spectttra_alpha": score, "fakeprint": min(0.99, score + 0.03)}
                    })
    return {"schema_version": "nilesoniq-score-dataset/1.0", "examples": rows}

class CalibratorTests(unittest.TestCase):
    def test_training_artifact_is_not_promoted(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "dataset.json"
            data.write_text(json.dumps(make_dataset()), encoding="utf-8")
            metrics = train_candidate(data, root / "out")
            self.assertTrue((root / "out" / "nilesoniq-aigm-score-calibrator.joblib").exists())
            self.assertTrue((root / "out" / "metrics.json").exists())
            self.assertEqual(metrics["promotion"], "not_promoted")
            self.assertFalse(metrics["automatic_deployment"])
    def test_rejects_artist_leakage(self):
        data = make_dataset()
        data["examples"][0]["artist_id"] = "shared"
        data["examples"][-1]["artist_id"] = "shared"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data.json"
            path.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(DatasetError, "Artist leakage"):
                load_and_validate(path)
    def test_rejects_unconfirmed_review(self):
        data = make_dataset()
        data["examples"][0]["human_review_status"] = "probable"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data.json"
            path.write_text(json.dumps(data), encoding="utf-8")
            with self.assertRaisesRegex(DatasetError, "not human-confirmed"):
                load_and_validate(path)

if __name__ == "__main__":
    unittest.main()
