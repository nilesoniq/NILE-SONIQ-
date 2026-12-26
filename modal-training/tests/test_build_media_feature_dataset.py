import unittest

from build_media_feature_dataset import build_feature_dataset


class FeatureDatasetBuildTests(unittest.TestCase):
    def test_rejects_wrong_manifest_modality(self):
        with self.assertRaisesRegex(ValueError, "modality"):
            build_feature_dataset({"schema_version": "1.0", "modality": "audio", "examples": []}, "artwork")

    def test_rejects_empty_manifest(self):
        with self.assertRaisesRegex(ValueError, "no media examples"):
            build_feature_dataset({"schema_version": "1.0", "modality": "audio", "examples": []}, "audio")

    def test_rejects_vision_for_audio(self):
        with self.assertRaisesRegex(ValueError, "only available for artwork"):
            build_feature_dataset({"schema_version": "1.0", "modality": "audio", "examples": []}, "audio", True)


if __name__ == "__main__":
    unittest.main()
