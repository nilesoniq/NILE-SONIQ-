import os
import unittest

from dataset import AUDIO_LABELS, SPLITS, DatasetError, _validate_https_url, canonical_audio_label


class DatasetSafetyTests(unittest.TestCase):
    def setUp(self):
        os.environ["NILESONIQ_ALLOWED_MANIFEST_HOSTS"] = "staging.example.test"
        os.environ["NILESONIQ_ALLOWED_MEDIA_HOSTS"] = "media.example.test"

    def test_manifest_https_allow_list(self):
        _validate_https_url("https://staging.example.test/manifest.json?sig=x", "NILESONIQ_ALLOWED_MANIFEST_HOSTS")

    def test_rejects_http(self):
        with self.assertRaises(DatasetError):
            _validate_https_url("http://staging.example.test/manifest.json", "NILESONIQ_ALLOWED_MANIFEST_HOSTS")

    def test_rejects_unlisted_host(self):
        with self.assertRaises(DatasetError):
            _validate_https_url("https://attacker.example/manifest.json", "NILESONIQ_ALLOWED_MANIFEST_HOSTS")

    def test_audio_labels_and_splits_are_explicit(self):
        self.assertEqual(AUDIO_LABELS, {"human_created", "ai_assisted", "ai_generated"})
        self.assertEqual(SPLITS, {"train", "validation", "test"})

    def test_nilesoniq_fully_ai_label_maps_to_model_label(self):
        self.assertEqual(canonical_audio_label("fully_ai_generated"), "ai_generated")
        self.assertEqual(canonical_audio_label("human_created"), "human_created")
        self.assertEqual(canonical_audio_label("ai_assisted"), "ai_assisted")

    def test_rejects_credentials_and_nonstandard_port(self):
        with self.assertRaises(DatasetError):
            _validate_https_url("https://user:pass@media.example.test/file.wav", "NILESONIQ_ALLOWED_MEDIA_HOSTS")
        with self.assertRaises(DatasetError):
            _validate_https_url("https://media.example.test:8443/file.wav", "NILESONIQ_ALLOWED_MEDIA_HOSTS")


if __name__ == "__main__":
    unittest.main()
