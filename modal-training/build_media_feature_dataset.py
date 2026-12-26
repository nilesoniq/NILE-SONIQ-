"""Download a frozen manifest, verify every media hash, and build a feature dataset.

This script uses only the exact consented files listed in the manifest. It
never assigns labels, trains, promotes or deploys a model.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import httpx

from media_features import (
    AUDIO_FEATURE_SCHEMA, ARTWORK_FEATURE_SCHEMA,
    extract_audio_features, extract_artwork_features,
)
from train_media_classifier import DATASET_SCHEMA


MAX_AUDIO_BYTES = 50 * 1024 * 1024
MAX_ARTWORK_BYTES = 5 * 1024 * 1024


def _allowed_hosts() -> set[str]:
    return {part.strip().lower() for part in os.environ.get("NILESONIQ_ALLOWED_MEDIA_HOSTS", "").split(",") if part.strip()}


def _download_verified(client: httpx.Client, item: dict, destination: Path, modality: str) -> None:
    parsed = urlparse(str(item.get("file_url") or ""))
    if parsed.scheme != "https" or not parsed.hostname or parsed.hostname.lower() not in _allowed_hosts():
        raise ValueError("Media URL host is not allow-listed.")
    if parsed.username or parsed.password or parsed.port not in (None, 443):
        raise ValueError("Media URL authority is not permitted.")
    limit = MAX_AUDIO_BYTES if modality == "audio" else MAX_ARTWORK_BYTES
    digest = hashlib.sha256()
    total = 0
    with client.stream("GET", item["file_url"]) as response:
        response.raise_for_status()
        length = response.headers.get("content-length")
        if length and int(length) > limit:
            raise ValueError("Media file exceeds the configured size limit.")
        with destination.open("wb") as output:
            for chunk in response.iter_bytes(1024 * 1024):
                total += len(chunk)
                if total > limit:
                    raise ValueError("Media file exceeds the configured size limit.")
                digest.update(chunk)
                output.write(chunk)
    if total == 0 or digest.hexdigest().lower() != str(item.get("sha256", "")).lower():
        raise ValueError(f"Media SHA-256 mismatch for song {item.get('song_id')}.")


def build_feature_dataset(manifest: dict, modality: str, vision: bool = False) -> dict:
    if manifest.get("schema_version") != "1.0" or manifest.get("modality") != modality:
        raise ValueError("Manifest schema or modality does not match the requested feature dataset.")
    if modality not in {"audio", "artwork"}:
        raise ValueError("Modality must be audio or artwork.")
    if vision and modality != "artwork":
        raise ValueError("Vision embeddings are only available for artwork.")
    examples = manifest.get("examples")
    if not isinstance(examples, list) or not examples:
        raise ValueError("Manifest has no media examples.")
    encoder = None
    if vision:
        from vision_features import ClipArtworkEncoder
        encoder = ClipArtworkEncoder()

    feature_examples = []
    seen = set()
    timeout = httpx.Timeout(connect=15, read=120, write=15, pool=15)
    with httpx.Client(timeout=timeout, follow_redirects=False) as client:
        with tempfile.TemporaryDirectory(prefix="nilesoniq-feature-build-") as directory:
            root = Path(directory)
            for index, item in enumerate(examples):
                required = ("song_id", "artist_id", "file_url", "sha256", "label", "consent", "consent_date", "human_review_status", "split")
                missing = [key for key in required if item.get(key) in (None, "")]
                if missing:
                    raise ValueError(f"Manifest example {index} is missing: {', '.join(missing)}")
                if item["consent"] is not True or item["human_review_status"] != "confirmed":
                    raise ValueError(f"Manifest example {index} is not consented and human-confirmed.")
                if item["split"] not in {"train", "validation", "test"}:
                    raise ValueError(f"Manifest example {index} has an invalid split.")
                song_id = str(item["song_id"])
                if song_id in seen:
                    raise ValueError(f"Duplicate song ID: {song_id}")
                seen.add(song_id)
                file_path = root / f"{index:06d}.media"
                _download_verified(client, item, file_path, modality)
                if modality == "audio":
                    result = extract_audio_features(file_path)
                    feature_schema = AUDIO_FEATURE_SCHEMA
                    payload = {"features": result["features"]}
                elif vision:
                    result = encoder.extract(file_path)
                    feature_schema = result["schema_version"]
                    payload = {"embedding": result["embedding"]}
                else:
                    result = extract_artwork_features(file_path)
                    feature_schema = ARTWORK_FEATURE_SCHEMA
                    payload = {"features": result["features"]}
                feature_examples.append({
                    "song_id": song_id,
                    "artist_id": str(item["artist_id"]),
                    "consent": True,
                    "consent_date": str(item["consent_date"]),
                    "human_review_status": "confirmed",
                    "label": ("ai_generated" if str(item["label"]).strip().lower() == "fully_ai_generated" else str(item["label"]).strip().lower()),
                    "split": str(item["split"]),
                    "feature_schema": feature_schema,
                    **payload,
                })
                file_path.unlink(missing_ok=True)

    schema = "artwork_vision" if vision else modality
    return {
        "schema_version": DATASET_SCHEMA,
        "dataset_version": manifest["dataset_version"],
        "modality": schema,
        "source_manifest_sha256": hashlib.sha256(
            json.dumps(manifest, separators=(",", ":"), sort_keys=True).encode()
        ).hexdigest(),
        "examples": feature_examples,
        "summary": {
            "examples": len(feature_examples),
            "artists": len({item["artist_id"] for item in feature_examples}),
            "training_started": False,
            "candidate_promoted": False,
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True, help="HTTPS URL to the expiring manifest")
    parser.add_argument("--manifest-sha256", required=True, help="SHA-256 returned by the manifest endpoint")
    parser.add_argument("--modality", choices=("audio", "artwork"), required=True)
    parser.add_argument("--vision", action="store_true", help="Use the pinned CLIP encoder for artwork")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    hosts = {part.strip().lower() for part in os.environ.get("NILESONIQ_ALLOWED_MANIFEST_HOSTS", "").split(",") if part.strip()}
    parsed = urlparse(args.manifest)
    if parsed.scheme != "https" or not parsed.hostname or parsed.hostname.lower() not in hosts:
        raise SystemExit("Manifest URL host is not allow-listed.")
    with httpx.Client(timeout=httpx.Timeout(connect=15, read=60, write=15, pool=15), follow_redirects=False) as client:
        response = client.get(args.manifest)
        response.raise_for_status()
        raw = response.content
    if hashlib.sha256(raw).hexdigest().lower() != args.manifest_sha256.lower():
        raise SystemExit("Manifest SHA-256 does not match.")
    manifest = json.loads(raw)
    result = build_feature_dataset(manifest, args.modality, args.vision)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2, sort_keys=True), encoding="utf-8")
    print(json.dumps(result["summary"], indent=2))


if __name__ == "__main__":
    main()
