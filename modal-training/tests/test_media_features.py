import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf
from PIL import Image

from media_features import (
    AUDIO_FEATURE_SCHEMA, ARTWORK_FEATURE_SCHEMA,
    extract_audio_features, extract_artwork_features,
)


class MediaFeatureTests(unittest.TestCase):
    def test_audio_features_capture_frequency_and_timbre(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "tone.wav"
            sr = 22050
            t = np.arange(sr * 2, dtype=np.float32) / sr
            tone = 0.4 * np.sin(2 * np.pi * 440 * t) + 0.1 * np.sin(2 * np.pi * 880 * t)
            sf.write(path, tone, sr)
            result = extract_audio_features(path)
            self.assertEqual(result["schema_version"], AUDIO_FEATURE_SCHEMA)
            self.assertIn("spectral_centroid_mean", result["features"])
            self.assertIn("spectral_flatness_mean", result["features"])
            self.assertIn("mfcc_00_mean", result["features"])
            self.assertTrue(all(np.isfinite(list(result["features"].values()))))

    def test_silent_audio_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "silence.wav"
            sf.write(path, np.zeros(22050, dtype=np.float32), 22050)
            with self.assertRaisesRegex(ValueError, "silent"):
                extract_audio_features(path)

    def test_artwork_features_capture_colour_and_texture(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cover.png"
            pixels = np.zeros((128, 128, 3), dtype=np.uint8)
            pixels[:, :64] = (220, 20, 20)
            pixels[:, 64:] = (20, 30, 220)
            Image.fromarray(pixels).save(path)
            result = extract_artwork_features(path)
            self.assertEqual(result["schema_version"], ARTWORK_FEATURE_SCHEMA)
            self.assertIn("red_hist_00", result["features"])
            self.assertIn("edge_density", result["features"])
            self.assertTrue(all(np.isfinite(list(result["features"].values()))))


if __name__ == "__main__":
    unittest.main()
