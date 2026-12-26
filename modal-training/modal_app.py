"""NileSoniq isolated training worker — validation/download phase only.

This service does not train a model, access production databases, or promote models.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
from typing import Any

import modal
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from dataset import validate_and_download_manifest

APP_NAME = "nilesoniq-training-worker"
image = modal.Image.debian_slim(python_version="3.11").pip_install_from_requirements(
    "modal-training/requirements.txt"
)
app = modal.App(APP_NAME)
api = FastAPI(title="NileSoniq Training Worker", version="0.1.0")


class JobRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contract_version: str = Field(pattern=r"^1\.0$")
    job_id: str = Field(min_length=8, max_length=120, pattern=r"^[A-Za-z0-9_-]+$")
    job_type: str = Field(pattern=r"^(audio|artwork)$")
    dataset_version: str = Field(min_length=3, max_length=120)
    manifest_url: str = Field(min_length=12, max_length=2048)
    manifest_sha256: str = Field(pattern=r"^[a-fA-F0-9]{64}$")
    callback_url: str = Field(min_length=12, max_length=2048)
    expires_at: str = Field(min_length=10, max_length=40)


def verify_request_signature(raw_body: bytes, timestamp: str, supplied: str) -> None:
    secret = os.environ.get("NILESONIQ_JOB_SIGNING_SECRET", "")
    if len(secret) < 32:
        raise HTTPException(status_code=503, detail="Job signing secret is not configured.")
    try:
        issued = int(timestamp)
    except ValueError:
        raise HTTPException(status_code=401, detail="Invalid request timestamp.")
    if abs(int(time.time()) - issued) > 300:
        raise HTTPException(status_code=401, detail="Request timestamp expired.")
    expected = hmac.new(secret.encode(), timestamp.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, supplied.lower()):
        raise HTTPException(status_code=401, detail="Invalid job signature.")


@api.get("/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "service": APP_NAME, "mode": "dataset-validation-only", "training_enabled": False}


@api.post("/v1/jobs")
async def submit_job(request: Request):
    raw = await request.body()
    verify_request_signature(
        raw,
        request.headers.get("x-nilesoniq-timestamp", ""),
        request.headers.get("x-nilesoniq-signature", ""),
    )
    try:
        payload = JobRequest.model_validate_json(raw)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid job contract: {exc}")
    from urllib.parse import urlparse
    callback_host = (urlparse(payload.callback_url).hostname or "").lower()
    allowed_callbacks = {
        x.strip().lower()
        for x in os.environ.get("NILESONIQ_ALLOWED_CALLBACK_HOSTS", "").split(",")
        if x.strip()
    }
    if urlparse(payload.callback_url).scheme != "https" or callback_host not in allowed_callbacks:
        raise HTTPException(status_code=422, detail="Callback URL host is not allow-listed.")
    import datetime
    try:
        expiry = datetime.datetime.fromisoformat(payload.expires_at.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid job expiry.")
    if expiry.tzinfo is None or expiry.timestamp() < time.time() or expiry.timestamp() > time.time() + 3600:
        raise HTTPException(status_code=422, detail="Job expiry is invalid or outside the one-hour window.")
    task = process_job.spawn(payload.model_dump())
    return {"accepted": True, "job_id": payload.job_id, "worker_call_id": task.object_id, "status": "queued"}


@app.function(
    image=image,
    secrets=[modal.Secret.from_name("nilesoniq-training-secrets")],
    timeout=600,
    cpu=2,
    memory=4096,
)
def process_job(payload: dict[str, Any]) -> dict[str, Any]:
    """Validate a frozen audio or artwork manifest and hash only listed files."""
    import asyncio
    import httpx

    job_id = payload["job_id"]
    started = int(time.time())
    stage = "download"
    try:
        result = asyncio.run(
            validate_and_download_manifest(
                manifest_url=payload["manifest_url"],
                expected_manifest_sha256=payload["manifest_sha256"],
                expected_dataset_version=payload["dataset_version"],
                job_id=job_id,
                expected_modality=payload["job_type"],
            )
        )
        stage = "callback"
        callback_payload = {
            "contract_version": "1.0",
            "job_id": job_id,
            "status": "completed",
            "job_type": payload["job_type"],
            "dataset_version": payload["dataset_version"],
            "stage": "dataset_validation",
            "training_started": False,
            "training_enabled": False,
            "verified_examples": result["verified_examples"],
            "manifest_sha256": result["manifest_sha256"],
            "started_at": started,
            "completed_at": int(time.time()),
        }
        send_callback(payload["callback_url"], callback_payload)
        return callback_payload
    except Exception as exc:
        failure = {
            "contract_version": "1.0",
            "job_id": job_id,
            "status": "failed",
            "job_type": payload.get("job_type", "audio"),
            "dataset_version": payload.get("dataset_version"),
            "failed_stage": stage,
            "error_code": "DATASET_VALIDATION_FAILED" if stage == "download" else "CALLBACK_FAILED",
            "message": str(exc)[:500],
            "training_started": False,
            "training_enabled": False,
            "completed_at": int(time.time()),
        }
        try:
            send_callback(payload["callback_url"], failure)
        except Exception:
            pass
        raise


def send_callback(url: str, payload: dict[str, Any]) -> None:
    import httpx
    secret = os.environ.get("NILESONIQ_CALLBACK_SIGNING_SECRET", "")
    if len(secret) < 32:
        raise RuntimeError("Callback signing secret is not configured.")
    body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode()
    timestamp = str(int(time.time()))
    signature = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    with httpx.Client(timeout=20, follow_redirects=False) as client:
        response = client.post(
            url,
            content=body,
            headers={
                "content-type": "application/json",
                "x-nilesoniq-timestamp": timestamp,
                "x-nilesoniq-signature": signature,
            },
        )
        response.raise_for_status()


@app.function(image=image)
@modal.asgi_app()
def web():
    return api
