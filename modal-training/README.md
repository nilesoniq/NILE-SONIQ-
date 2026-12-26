# NileSoniq Modal Training Worker — Phase 1

This is an isolated, **validation-only** worker. It does not train a model, access D1, make screening decisions, or promote a candidate. AIGM remains the live detector.

## What Phase 1 does

1. Accepts a signed Cloudflare job request at `POST /v1/jobs`.
2. Checks the request signature and timestamp.
3. Starts a background Modal function.
4. Fetches the signed manifest over HTTPS from an explicitly allow-listed host.
5. Verifies the manifest SHA-256 and dataset version.
6. Requires dated consent, an allowed audio label, a valid split and a file hash for every example.
7. Rejects artist leakage across train/validation/test.
8. Downloads only the listed audio files, verifies each SHA-256, and deletes temporary files.
9. Sends a signed completion/failure callback to Cloudflare.

A successful callback explicitly says `training_started: false` and `training_enabled: false`. It is a dataset-integrity test, not a trained model.

## Modal secrets

Create a Modal Secret named `nilesoniq-training-secrets` with:

- `NILESONIQ_JOB_SIGNING_SECRET` — random secret, at least 32 characters.
- `NILESONIQ_CALLBACK_SIGNING_SECRET` — a different random secret, at least 32 characters.
- `NILESONIQ_ALLOWED_MANIFEST_HOSTS` — exact hostname(s) serving signed manifests.
- `NILESONIQ_ALLOWED_MEDIA_HOSTS` — exact hostname(s) serving signed media.
- `NILESONIQ_ALLOWED_CALLBACK_HOSTS` — exact Cloudflare preview Worker hostname(s) allowed to receive callbacks.

Do not commit secrets. Do not use production credentials. Cloudflare must store the matching signing secrets as Worker secrets, and callback verification must be implemented before sending real jobs.

## Deploy

From the repository root:

```bash
python -m pip install modal
modal setup
modal secret create nilesoniq-training-secrets NILESONIQ_JOB_SIGNING_SECRET='...' NILESONIQ_CALLBACK_SIGNING_SECRET='...' NILESONIQ_ALLOWED_MANIFEST_HOSTS='your-staging-manifest-host' NILESONIQ_ALLOWED_MEDIA_HOSTS='your-staging-media-host' NILESONIQ_ALLOWED_CALLBACK_HOSTS='your-preview-worker-host'
modal deploy modal-training/modal_app.py
```

Modal will print the endpoint URL. Do not add it to Cloudflare production settings yet.

## Request signature

Sign the exact request body bytes using HMAC-SHA256 over:

```
<unix_timestamp>.<raw_request_body>
```

Send the hex digest in `X-NileSoniq-Signature` and timestamp in `X-NileSoniq-Timestamp`.

## Current contract limitations

The current Cloudflare export endpoint returns database rows, not a frozen R2 manifest with per-file SHA-256 values and train/validation/test splits. Therefore this worker is not yet connected to that export endpoint. The next Cloudflare-side change must build and freeze the manifest in staging R2, produce short-lived signed file URLs, and send the signed job request. Only then can the integration be exercised end-to-end.

Artwork training and all actual model training are intentionally out of scope for this phase.

## Convert the admin export into a calibration dataset

The export converter is deliberately strict and does not download audio or start training:

```bash
python modal-training/convert_export.py --input admin-export.json --output score-dataset.json
```

It includes only rows with a supported human-reviewed audio label, dated training consent, confirmed review confidence, a completed screening report, and no unresolved artist dispute. It extracts only `audio.model_scores`; a report containing only the overall `ai_probability` is rejected rather than treated as component evidence. It maps NileSoniq's `fully_ai_generated` label to the calibrator's `ai_generated` label.

Artist IDs are assigned deterministically to train/validation/test (70/15/15 buckets), so songs from one artist cannot cross splits. Review the conversion summary and class counts before attempting calibration. The calibrator's minimum class-count checks remain the final gate. An empty export is a hard failure.


## Raw audio and artwork analysis — feature extraction stage

The development branch now includes `media_features.py`:

- Audio: decodes the waveform and calculates MFCCs, chroma, spectral contrast, centroid, bandwidth, rolloff, flatness, spectral flux, zero-crossing rate, RMS/dynamics, harmonic/percussive energy and tempo. This captures frequency, timbre, rhythm and dynamics rather than relying only on the detector's final probability.
- Artwork: calculates RGB/HSV colour histograms, luminance, colourfulness, edge density and texture-related descriptors from the actual cover image.
- Each track has a separate versioned feature schema. The feature vectors are evidence for later learning, not automatic AI verdicts.

These are the first measurable raw-media descriptors, not the final learned detectors. Low-level artwork descriptors do not understand subjects or composition; a pretrained vision embedding stage is still needed for richer visual understanding. Likewise, audio descriptors do not prove a song is AI-generated. The next integration step is a consent-checked, hash-verified manifest that includes both audio and artwork, followed by separate artist-held-out audio and artwork model candidates. Production screening remains unchanged.


## Semantic artwork embeddings (optional next-stage encoder)

`vision_features.py` adds a frozen CLIP vision-encoder interface. It converts the actual cover image into a normalized semantic image embedding, which can represent richer visual similarity than colour/edge statistics alone. It does **not** classify an image as AI-generated.

The optional dependencies are isolated in `requirements-vision.txt` so the core validation worker does not install a large deep-learning stack unnecessarily. Before use, set `NILESONIQ_VISION_MODEL_REVISION` to an immutable Hugging Face model commit SHA; the encoder refuses to run without it and records the model ID, revision, preprocessing contract and embedding dimension with each result. The default model ID is `openai/clip-vit-base-patch32`, but the exact immutable revision must be selected and reviewed before any dataset is generated.

The vision encoder is not yet wired into the Modal job flow or trained against NileSoniq's own confirmed labels. That integration requires the frozen multimodal manifest to include artwork URL and SHA-256, plus consent and confirmed review for the artwork label. Keep artwork labels separate from audio labels. Do not treat an image embedding or CLIP similarity as proof of AI authorship.


## Separate audio and artwork candidate training

`train_media_classifier.py` trains an isolated candidate from an already-extracted feature dataset. Run it separately for each modality:

```bash
python modal-training/train_media_classifier.py --dataset audio-features.json --modality audio --output-dir candidates/audio
python modal-training/train_media_classifier.py --dataset artwork-features.json --modality artwork --output-dir candidates/artwork
python modal-training/train_media_classifier.py --dataset artwork-vision-features.json --modality artwork_vision --output-dir candidates/artwork-vision
```

The dataset contract is `nilesoniq-media-feature-dataset/1.0`. Each example must include a song ID, artist ID, dated consent, confirmed human review, one of the three supported labels, an artist-held-out split, and the matching feature schema. Every class needs at least 10 training examples and 3 each for validation and test. The trainer rejects artist leakage, duplicate songs, inconsistent feature dimensions and non-finite values. It reports per-class precision/recall/F1, confusion matrix, accuracy and macro-F1. Artifacts are candidates only; no promotion or production deployment is possible from this script.

This trainer consumes feature datasets; it does not yet build those datasets from Cloudflare's export or frozen media manifest. That is the next integration task. The audio and artwork labels must be separately confirmed by a human.


## Cloudflare frozen media manifests and feature-dataset builder

The development Worker now has a Super Admin-only endpoint:

```http
POST /api/admin/ai-training/manifest
Content-Type: application/json

{"modality":"audio","limit":25,"offset":0}
```

Use `modality: "artwork"` for cover images. The endpoint selects only rows with dated training consent, confirmed human review, a completed screening record, and no unresolved artist dispute. It reads the actual media objects from the Worker R2 binding, computes SHA-256 hashes, assigns a deterministic artist-level 70/15/15 split, and stores the frozen manifest in R2. It returns a random-token manifest URL, its SHA-256, dataset version and expiry. Manifest URLs expire after one hour. The batch size is 1–100 and `offset` supports pagination; use the same modality and increase offset to collect further batches. The endpoint hashes at most 100 MiB per request. The public manifest route exposes only the short-lived, high-entropy token URL; expired manifests are deleted when accessed.

The manifest's media URLs are rewritten to the same Worker origin that created it. This is important in preview: preview jobs must use the staging Worker and staging R2 binding, never production media. Keep `NILESONIQ_ALLOWED_MANIFEST_HOSTS` and `NILESONIQ_ALLOWED_MEDIA_HOSTS` restricted to the staging Worker host for staging tests.

Build actual features from a returned manifest:

```bash
python modal-training/build_media_feature_dataset.py --manifest "[manifest_url]" --manifest-sha256 "[manifest_sha256]" --modality audio --output audio-features.json
python modal-training/build_media_feature_dataset.py --manifest "[manifest_url]" --manifest-sha256 "[manifest_sha256]" --modality artwork --output artwork-features.json
```

For semantic artwork embeddings, install `requirements-vision.txt`, set an immutable `NILESONIQ_VISION_MODEL_REVISION`, then add `--vision` and train that output with `--modality artwork_vision`. The feature builder verifies the manifest hash and each media SHA-256 before extracting features. It downloads only manifest-listed files into temporary storage and removes them after extraction. It preserves the separate human-reviewed labels and artist splits; it never creates labels from model predictions.

The Modal worker accepts both `job_type: "audio"` and `job_type: "artwork"` for hash-validation jobs. It still reports `training_started: false`: the present Modal endpoint validates datasets only and does not launch training. Do not treat a successful validation callback as a trained model.
