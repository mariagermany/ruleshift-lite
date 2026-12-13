"""Offline, frozen old-rule-to-body retrieval baseline (not stale classification).

Python 3.12: python -m pip install onnxruntime==1.32.0 tokenizers==0.23.3 numpy==2.5.5
Download both public assets once from the official pinned repository. No text is sent to it.
  Standard source: https://huggingface.co/intfloat/multilingual-e5-small/tree/614241f622f53c4eeff9890bdc4f31cfecc418b3/onnx
  Files: model_qint8_avx512_vnni.onnx, tokenizer.json (run tested on VNNI CPU).
Run: python semantic-rank.py heldout.json /path/to/model_qint8_avx512_vnni.onnx /path/to/tokenizer.json > rankings.json
Compare: node compare-search.mjs heldout.json rankings.json
Reference: Wang et al., Multilingual E5 Text Embeddings, arXiv:2402.05672.
"""
import argparse
from hashlib import file_digest, sha256
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL = "intfloat/multilingual-e5-small"
REVISION = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
MODEL_HASH = "dd476dd0c2514e9b9be83aeb3853fac0763e0bdf4a71645407587d77c48a2d88"
TOKENIZER_HASH = "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39"

def verify(path, expected):
    with path.open("rb") as source:
        if file_digest(source, "sha256").hexdigest() != expected:
            raise ValueError(f"Wrong SHA-256: {path}. Use the pinned evaluation assets.")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("weights", type=Path)
    parser.add_argument("tokenizer", type=Path)
    args = parser.parse_args()
    verify(args.weights, MODEL_HASH)
    verify(args.tokenizer, TOKENIZER_HASH)
    raw = args.fixture.read_bytes()
    cases = json.loads(raw)["cases"]
    tokenizer = Tokenizer.from_file(str(args.tokenizer))
    tokenizer.enable_truncation(max_length=512)
    pad = tokenizer.token_to_id("<pad>")
    if pad is None:
        raise ValueError("E5 tokenizer is missing its pad token.")
    tokenizer.enable_padding(pad_id=pad, pad_token="<pad>")
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    session = ort.InferenceSession(str(args.weights), sess_options=opts, providers=["CPUExecutionProvider"])
    rankings = {}
    for case in cases:
        docs = [(doc["id"], doc["body"]) for doc in case["documents"]]
        # Labels, titles and new rule are never passed to the encoder.
        items = tokenizer.encode_batch(["query: " + case["before"]] + ["passage: " + body for _, body in docs])
        inputs = {
            "input_ids": np.array([e.ids for e in items], dtype=np.int64),
            "attention_mask": np.array([e.attention_mask for e in items], dtype=np.int64),
            "token_type_ids": np.array([e.type_ids for e in items], dtype=np.int64),
        }
        states = session.run(["last_hidden_state"], inputs)[0]
        mask = inputs["attention_mask"][..., None]
        vectors = (states * mask).sum(axis=1) / mask.sum(axis=1)
        vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
        scores = vectors[1:] @ vectors[0]
        ranked = sorted(zip(docs, scores, strict=True), key=lambda item: -item[1])
        rankings[case["id"]] = [{"id": item[0][0], "score": float(item[1])} for item in ranked]
    print(json.dumps({"model": MODEL, "revision": REVISION, "fixtureSha256": sha256(raw).hexdigest(),
                      "query": "before", "passage": "document body", "rankings": rankings}, indent=2))

if __name__ == "__main__":
    main()
