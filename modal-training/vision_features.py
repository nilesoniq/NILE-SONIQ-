"""Optional semantic artwork embeddings using a pinned CLIP vision encoder.

This is an isolated feature extractor, not a classifier or AI-art verdict.
The caller must supply an immutable Hugging Face model revision. Model weights
are never silently updated to a moving branch.
"""
from __future__ import annotations

import math
import os
from pathlib import Path
from typing import Any

VISION_FEATURE_SCHEMA = "nilesoniq-artwork-vision-embedding/1.0"
DEFAULT_MODEL_ID = "openai/clip-vit-base-patch32"


def normalize_embedding(values: Any) -> list[float]:
    """Validate and L2-normalize a one-dimensional embedding."""
    try:
        vector = [float(value) for value in values]
    except (TypeError, ValueError) as exc:
        raise ValueError("Vision encoder returned an invalid embedding.") from exc
    if not vector or not all(math.isfinite(value) for value in vector):
        raise ValueError("Vision encoder returned an empty or non-finite embedding.")
    norm = math.sqrt(sum(value * value for value in vector))
    if norm <= 1e-12:
        raise ValueError("Vision encoder returned a zero embedding.")
    return [round(value / norm, 8) for value in vector]


class ClipArtworkEncoder:
    """Frozen CLIP vision encoder; only embeddings are emitted, never labels."""

    def __init__(
        self,
        model_id: str | None = None,
        revision: str | None = None,
        device: str | None = None,
        local_files_only: bool = False,
    ):
        self.model_id = model_id or os.environ.get("NILESONIQ_VISION_MODEL_ID", DEFAULT_MODEL_ID)
        self.revision = revision or os.environ.get("NILESONIQ_VISION_MODEL_REVISION")
        if not self.revision:
            raise ValueError(
                "Set NILESONIQ_VISION_MODEL_REVISION to an immutable model commit SHA."
            )
        self.device = device
        self.local_files_only = local_files_only
        self._model = None
        self._processor = None

    def _load(self):
        if self._model is not None:
            return
        try:
            import torch
            from transformers import CLIPModel, CLIPProcessor
        except ImportError as exc:
            raise RuntimeError(
                "Install modal-training/requirements-vision.txt to use semantic artwork embeddings."
            ) from exc
        selected_device = self.device or ("cuda" if torch.cuda.is_available() else "cpu")
        self._processor = CLIPProcessor.from_pretrained(
            self.model_id, revision=self.revision, local_files_only=self.local_files_only
        )
        self._model = CLIPModel.from_pretrained(
            self.model_id, revision=self.revision, local_files_only=self.local_files_only
        ).to(selected_device)
        self._model.eval()
        self.device = selected_device

    def extract(self, path: str | Path) -> dict:
        from PIL import Image
        import torch

        self._load()
        with Image.open(path) as source:
            image = source.convert("RGB")
            inputs = self._processor(images=image, return_tensors="pt")
        inputs = {key: value.to(self.device) for key, value in inputs.items()}
        with torch.inference_mode():
            vector = self._model.get_image_features(**inputs)[0].detach().cpu().tolist()
        embedding = normalize_embedding(vector)
        return {
            "schema_version": VISION_FEATURE_SCHEMA,
            "model_id": self.model_id,
            "model_revision": self.revision,
            "preprocessing": "CLIPProcessor RGB; pinned processor and model revision",
            "embedding": embedding,
            "embedding_dimension": len(embedding),
        }
