import unittest

from vision_features import (
    ClipArtworkEncoder, VISION_FEATURE_SCHEMA, normalize_embedding,
)


class VisionFeatureTests(unittest.TestCase):
    def test_embedding_is_l2_normalized(self):
        result = normalize_embedding([3.0, 4.0])
        self.assertEqual(result, [0.6, 0.8])

    def test_invalid_embedding_is_rejected(self):
        for vector in ([], [0.0, 0.0], [float("nan")], [float("inf")]):
            with self.subTest(vector=vector):
                with self.assertRaises(ValueError):
                    normalize_embedding(vector)

    def test_encoder_requires_immutable_model_revision(self):
        with self.assertRaisesRegex(ValueError, "immutable model commit SHA"):
            ClipArtworkEncoder(model_id="openai/clip-vit-base-patch32", revision=None)

    def test_schema_is_versioned(self):
        self.assertEqual(VISION_FEATURE_SCHEMA, "nilesoniq-artwork-vision-embedding/1.0")


if __name__ == "__main__":
    unittest.main()
