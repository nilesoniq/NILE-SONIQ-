"""Strict frozen-manifest validation and temporary file verification."""
from __future__ import annotations

import hashlib
import os
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import httpx

AUDIO_LABELS = {"human_created", "ai_assisted", "ai_generated"}
ARTWORK_LABELS = {"human_created", "ai_generated"}
AUDIO_LABEL_ALIASES = {"fully_ai_generated": "ai_generated"}
SPLITS = {"train", "validation", "test"}
MAX_MANIFEST_BYTES = 5 * 1024 * 1024
MAX_AUDIO_BYTES = 50 * 1024 * 1024
MAX_ARTWORK_BYTES = 5 * 1024 * 1024


def canonical_audio_label(value: str) -> str:
    """Map NileSoniq admin-review labels to the model contract labels."""
    label = str(value or "").strip().lower()
    return AUDIO_LABEL_ALIASES.get(label, label)



class DatasetError(ValueError):
    pass


def _allowed_hosts(env_name: str) -> set[str]:
    return {
        item.strip().lower()
        for item in os.environ.get(env_name, "").split(",")
        if item.strip()
    }


def _validate_https_url(url: str, env_name: str) -> None:
    parsed = urlparse(url)
    allowed = _allowed_hosts(env_name)
    if parsed.scheme != "https" or not parsed.hostname or parsed.hostname.lower() not in allowed:
        raise DatasetError(f"URL host is not allow-listed for {env_name}.")
    if parsed.username or parsed.password or parsed.port not in (None, 443):
        raise DatasetError("URL authority is not permitted.")


def _download(client: httpx.Client, url: str, destination: Path, limit: int) -> str:
    total = 0
    digest = hashlib.sha256()
    with client.stream("GET", url) as response:
        if response.status_code != 200:
            raise DatasetError(f"Download failed with HTTP {response.status_code}.")
        length = response.headers.get("content-length")
        if length and int(length) > limit:
            raise DatasetError("File exceeds configured size limit.")
        with destination.open("wb") as output:
            for chunk in response.iter_bytes(1024 * 1024):
                total += len(chunk)
                if total > limit:
                    raise DatasetError("File exceeds configured size limit.")
                digest.update(chunk)
                output.write(chunk)
    if total == 0:
        raise DatasetError("Downloaded file is empty.")
    return digest.hexdigest()


async def validate_and_download_manifest(
    manifest_url: str,
    expected_manifest_sha256: str,
    expected_dataset_version: str,
    job_id: str,
    expected_modality: str = "audio",
) -> dict:
    _validate_https_url(manifest_url, "NILESONIQ_ALLOWED_MANIFEST_HOSTS")
    timeout = httpx.Timeout(connect=15, read=90, write=15, pool=15)
    with httpx.Client(timeout=timeout, follow_redirects=False) as client:
        response = client.get(manifest_url)
        response.raise_for_status()
        raw = response.content
        if not raw or len(raw) > MAX_MANIFEST_BYTES:
            raise DatasetError("Manifest is empty or exceeds size limit.")
        manifest_hash = hashlib.sha256(raw).hexdigest()
        if manifest_hash.lower() != expected_manifest_sha256.lower():
            raise DatasetError("Manifest SHA-256 does not match the job request.")
        import json
        manifest = json.loads(raw)

        if manifest.get("schema_version") != "1.0":
            raise DatasetError("Unsupported manifest schema version.")
        modality = manifest.get("modality", "audio")
        if modality not in {"audio", "artwork"} or modality != expected_modality:
            raise DatasetError("Manifest modality does not match the requested job.")
        if manifest.get("dataset_version") != expected_dataset_version:
            raise DatasetError("Manifest dataset version does not match the job.")
        examples = manifest.get("examples")
        if not isinstance(examples, list) or not examples:
            raise DatasetError("Manifest contains no examples.")

        seen_ids = set()
        artist_splits: dict[str, set[str]] = {}
        with tempfile.TemporaryDirectory(prefix=f"nilesoniq-{job_id}-") as temp_dir:
            root = Path(temp_dir)
            for index, item in enumerate(examples):
                required = ("song_id", "artist_id", "file_url", "sha256", "label", "consent", "consent_date", "human_review_status", "dispute_status", "split")
                missing = [key for key in required if item.get(key) in (None, "")]
                if missing:
                    raise DatasetError(f"Example {index} missing fields: {', '.join(missing)}")
                if item["consent"] is not True or not item["consent_date"]:
                    raise DatasetError(f"Example {index} does not have dated artist consent.")
                if item["human_review_status"] != "confirmed":
                    raise DatasetError(f"Example {index} is not human-confirmed.")
                if item["dispute_status"] not in {"none", "resolved"}:
                    raise DatasetError(f"Example {index} has an unresolved artist dispute.")
                if not str(item["artist_id"]).strip():
                    raise DatasetError(f"Example {index} has no artist ID.")
                canonical_label = canonical_audio_label(item["label"]) if modality == "audio" else str(item["label"]).strip().lower()
                allowed_labels = AUDIO_LABELS if modality == "audio" else ARTWORK_LABELS
                if canonical_label not in allowed_labels:
                    raise DatasetError(f"Example {index} has an invalid {modality} label.")
                if item["split"] not in SPLITS:
                    raise DatasetError(f"Example {index} has an invalid split.")
                if item["song_id"] in seen_ids:
                    raise DatasetError(f"Duplicate song ID: {item['song_id']}")
                seen_ids.add(item["song_id"])
                artist_splits.setdefault(str(item["artist_id"]), set()).add(item["split"])
                _validate_https_url(item["file_url"], "NILESONIQ_ALLOWED_MEDIA_HOSTS")
                if len(str(item["sha256"])) != 64:
                    raise DatasetError(f"Example {index} has an invalid file hash.")
                destination = root / f"{index:06d}.{modality}"
                file_limit = MAX_AUDIO_BYTES if modality == "audio" else MAX_ARTWORK_BYTES
                actual_hash = _download(client, item["file_url"], destination, file_limit)
                if actual_hash.lower() != str(item["sha256"]).lower():
                    raise DatasetError(f"File hash mismatch for song {item['song_id']}.")
                destination.unlink(missing_ok=True)

            leaked = [artist for artist, splits in artist_splits.items() if len(splits) > 1]
            if leaked:
                raise DatasetError("Artist leakage detected across dataset splits.")
    return {"verified_examples": len(examples), "manifest_sha256": manifest_hash, "modality": modality}
