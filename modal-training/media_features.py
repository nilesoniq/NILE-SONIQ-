"""Deterministic raw-media feature extraction for NileSoniq AIGM.

Audio features describe acoustic/frequency structure; artwork features describe
low-level visual structure. They are evidence vectors, never standalone AI
verdicts. A later vision-embedding stage can add semantic image representations.
"""
from __future__ import annotations

from pathlib import Path
import math

import librosa
import numpy as np
from PIL import Image, ImageFilter, ImageStat


AUDIO_SAMPLE_RATE = 22050
AUDIO_FEATURE_SCHEMA = "nilesoniq-audio-features/1.0"
ARTWORK_FEATURE_SCHEMA = "nilesoniq-artwork-features/1.0"


def _finite(values: np.ndarray) -> list[float]:
    values = np.asarray(values, dtype=np.float64).reshape(-1)
    values = np.nan_to_num(values, nan=0.0, posinf=0.0, neginf=0.0)
    return [round(float(x), 8) for x in values]


def _summary(values: np.ndarray, prefix: str, output: dict[str, float]) -> None:
    values = np.asarray(values, dtype=np.float64)
    if values.ndim == 1:
        values = values[np.newaxis, :]
    for index, row in enumerate(values):
        output[f"{prefix}_{index:02d}_mean"] = float(np.mean(row))
        output[f"{prefix}_{index:02d}_std"] = float(np.std(row))


def extract_audio_features(path: str | Path) -> dict:
    """Extract reproducible frequency, timbre, rhythm and dynamics features."""
    signal, sr = librosa.load(str(path), sr=AUDIO_SAMPLE_RATE, mono=True)
    if signal.size < sr:
        raise ValueError("Audio must contain at least one second of decodable sound.")
    if not np.isfinite(signal).all() or float(np.max(np.abs(signal))) < 1e-8:
        raise ValueError("Audio is silent or contains invalid samples.")

    output: dict[str, float] = {}
    stft = np.abs(librosa.stft(signal, n_fft=2048, hop_length=512))
    _summary(librosa.feature.mfcc(y=signal, sr=sr, n_mfcc=20), "mfcc", output)
    _summary(librosa.feature.chroma_stft(S=stft**2, sr=sr), "chroma", output)
    _summary(librosa.feature.spectral_contrast(S=stft, sr=sr), "spectral_contrast", output)

    scalar_features = {
        "duration_seconds": librosa.get_duration(y=signal, sr=sr),
        "rms_mean": float(np.mean(librosa.feature.rms(S=stft))),
        "rms_std": float(np.std(librosa.feature.rms(S=stft))),
        "zero_crossing_rate_mean": float(np.mean(librosa.feature.zero_crossing_rate(y=signal))),
        "spectral_centroid_mean": float(np.mean(librosa.feature.spectral_centroid(S=stft, sr=sr))),
        "spectral_bandwidth_mean": float(np.mean(librosa.feature.spectral_bandwidth(S=stft, sr=sr))),
        "spectral_rolloff_mean": float(np.mean(librosa.feature.spectral_rolloff(S=stft, sr=sr))),
        "spectral_flatness_mean": float(np.mean(librosa.feature.spectral_flatness(S=stft))),
        "spectral_flux_mean": float(np.mean(np.maximum(0.0, np.diff(stft, axis=1)))),
        "tempo_bpm": float(librosa.feature.tempo(y=signal, sr=sr)[0]),
        "harmonic_rms": float(np.sqrt(np.mean(librosa.effects.harmonic(signal) ** 2))),
        "percussive_rms": float(np.sqrt(np.mean(librosa.effects.percussive(signal) ** 2))),
        "peak_amplitude": float(np.max(np.abs(signal))),
        "crest_factor": float(np.max(np.abs(signal)) / (np.sqrt(np.mean(signal**2)) + 1e-12)),
    }
    output.update(scalar_features)
    if not all(math.isfinite(v) for v in output.values()):
        raise ValueError("Audio feature extraction produced a non-finite value.")
    return {
        "schema_version": AUDIO_FEATURE_SCHEMA,
        "sample_rate": sr,
        "features": {key: round(float(value), 8) for key, value in sorted(output.items())},
    }


def extract_artwork_features(path: str | Path) -> dict:
    """Extract low-level colour, luminance, texture and edge descriptors."""
    with Image.open(path) as source:
        image = source.convert("RGB")
        width, height = image.size
        if width < 32 or height < 32:
            raise ValueError("Artwork must be at least 32 by 32 pixels.")
        image.thumbnail((512, 512))
        rgb = np.asarray(image, dtype=np.float32) / 255.0

    features: dict[str, float] = {
        "width": float(width),
        "height": float(height),
        "aspect_ratio": float(width / height),
    }
    for channel, name in enumerate(("red", "green", "blue")):
        hist, _ = np.histogram(rgb[:, :, channel], bins=16, range=(0.0, 1.0), density=True)
        for i, value in enumerate(hist):
            features[f"{name}_hist_{i:02d}"] = float(value)

    hsv = np.asarray(Image.fromarray((rgb * 255).astype(np.uint8)).convert("HSV"), dtype=np.float32)
    for channel, name, bins, limits in ((0, "hue", 18, (0, 255)), (1, "saturation", 16, (0, 255)), (2, "value", 16, (0, 255))):
        hist, _ = np.histogram(hsv[:, :, channel], bins=bins, range=limits, density=True)
        for i, value in enumerate(hist):
            features[f"{name}_hist_{i:02d}"] = float(value)

    gray = np.asarray(image.convert("L"), dtype=np.float32) / 255.0
    gx, gy = np.gradient(gray)
    edge = np.sqrt(gx * gx + gy * gy)
    features.update({
        "luminance_mean": float(np.mean(gray)),
        "luminance_std": float(np.std(gray)),
        "edge_strength_mean": float(np.mean(edge)),
        "edge_density": float(np.mean(edge > 0.08)),
        "colourfulness": float(np.mean(np.abs(rgb[:, :, 0] - rgb[:, :, 1])) +
                                np.mean(np.abs((rgb[:, :, 0] + rgb[:, :, 1]) / 2 - rgb[:, :, 2]))),
    })
    features = {key: round(float(value), 8) for key, value in sorted(features.items())}
    if not all(math.isfinite(v) for v in features.values()):
        raise ValueError("Artwork feature extraction produced a non-finite value.")
    return {"schema_version": ARTWORK_FEATURE_SCHEMA, "features": features}
