# NileSoniq AIGM v1 — first learning engine

## Scope
The first candidate is a three-class score calibrator. It learns from existing AIGM component scores (model_scores) and confirmed human labels (human_created, ai_assisted, ai_generated). It does not fine-tune SpecTTTra or Fakeprint weights, inspect raw audio, identify a named generator, change production screening, or promote itself.

## Input contract
A frozen JSON dataset uses schema nilesoniq-score-dataset/1.0 and has an examples array. Each row requires song_id, artist_id, dated consent, human_review_status=confirmed, a supported label, a train/validation/test split, and identical named model_scores in the range 0..1.

The same artist must occur in exactly one split. The trainer rejects duplicate song IDs, unconfirmed or non-consented records, inconsistent score fields, invalid labels, missing classes, and artist leakage. Minimum counts are 10 training examples and 3 examples in each evaluation split per class.

## Run in an isolated environment
Install modal-training/requirements.txt, then run:

    python modal-training/train_calibrator.py --dataset /path/to/frozen-score-dataset.json --output-dir /path/to/candidate-output

Outputs are a joblib candidate and metrics.json containing validation/test accuracy, macro-F1, confusion matrix, and per-class precision/recall/F1. The test split is held out. Promotion remains not_promoted; no deployment or production pointer update exists.

## Integration still required
The current Cloudflare export is media records, not this frozen score dataset. Cloudflare staging must build an immutable score manifest from stored screening report component scores and confirmed human reviews, with consent proof and artist-separated splits. Exact model_scores keys and numeric semantics must be verified against actual reports. Never invent missing component scores or substitute a detector verdict for a human label.

## Limits
This improves score interpretation only. Named generator attribution and a fully independent audio model are later phases requiring verified labelled examples from each generator.


## Raw-media feature extraction track

The development branch also contains `media_features.py`, which operates on the actual files rather than detector verdicts:

- Audio features: MFCC and chroma summaries, spectral contrast, centroid, bandwidth, rolloff, flatness, spectral flux, zero-crossing rate, RMS, harmonic/percussive energy, crest factor and tempo.
- Artwork features: RGB and HSV histograms, luminance, colourfulness, edge strength/density and aspect ratio.

The extractors emit separate versioned feature maps (`nilesoniq-audio-features/1.0` and `nilesoniq-artwork-features/1.0`). They do not assign labels or AI probabilities. A learned audio candidate and a learned artwork candidate must be trained and evaluated separately against confirmed human labels, with artist-held-out splits. The current manifest validator and score calibrator do not yet consume these raw-media feature maps.

For richer artwork understanding, the next stage is to add a pretrained vision encoder and freeze its model/version and preprocessing in the dataset contract. Low-level colour and texture descriptors alone cannot recognise depicted subjects or composition. The same principle applies to audio: frequency descriptors are useful signals, but only a sufficiently diverse, verified dataset can teach the model which combinations generalise to AI-generated music.
