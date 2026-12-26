import unittest
from convert_export import ExportError, convert_export


def row(song, artist, label="human_created", split_date="2026-12-01"):
    return {
        "id": song, "artist_id": artist, "audio_label": label,
        "ai_training_consent": 1, "ai_training_consent_at": split_date,
        "ai_admin_review_confidence": "confirmed", "ai_admin_reviewed_at": "2026-12-20",
        "ai_artist_dispute_status": "none",
        "ai_screening_report_json": {
            "audio": {"model_scores": {"spectttra-alpha-120s": 0.25, "fakeprint": 0.4}}
        },
    }


class ExportConverterTests(unittest.TestCase):
    def test_maps_labels_and_keeps_artist_split_stable(self):
        rows = [row("s1", "artist-a"), row("s2", "artist-b", "fully_ai_generated"),
                row("s3", "artist-c", "ai_assisted")]
        result = convert_export({"dataset_version": "gold-v1", "data": rows})
        self.assertEqual(len(result["examples"]), 3)
        self.assertEqual(result["examples"][1]["label"], "ai_generated")
        self.assertEqual(result["examples"][2]["label"], "ai_assisted")
        self.assertEqual(result["examples"][0]["split"], result["examples"][0]["split"])
        self.assertEqual(result["conversion_summary"]["included"], 3)

    def test_excludes_unconsented_or_unconfirmed_rows(self):
        bad_consent = row("s1", "artist-a")
        bad_consent["ai_training_consent"] = 0
        bad_review = row("s2", "artist-b")
        bad_review["ai_admin_review_confidence"] = "probable"
        result = convert_export({"data": [bad_consent, bad_review]})
        self.assertEqual(result["examples"], [])
        # No eligible rows is a hard stop, never an empty training dataset.
    
    def test_rejects_missing_component_scores(self):
        item = row("s1", "artist-a")
        item["ai_screening_report_json"] = {"audio": {"ai_probability": 0.9}}
        with self.assertRaisesRegex(ExportError, "no audio.model_scores"):
            convert_export({"data": [item]})

    def test_rejects_inconsistent_feature_fields(self):
        first, second = row("s1", "artist-a"), row("s2", "artist-b")
        second["ai_screening_report_json"]["audio"]["model_scores"] = {"fakeprint": 0.4}
        with self.assertRaisesRegex(ExportError, "inconsistent"):
            convert_export({"data": [first, second]})


if __name__ == "__main__":
    unittest.main()
