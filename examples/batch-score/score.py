"""A batch job made movable with daima_ckpt: score every review in a set, one at a time.

Each item stands in for slow per-item work (calling a model on one example in an eval set); here the
score is a small word-list sentiment score so the example runs anywhere with plain Python.
Run it with:  daima run -- python3 score.py
Items already scored are never scored again after a power cut; the final results are identical to an
uninterrupted run.
"""
import json
import os
import time

import daima_ckpt as dc

N = int(os.environ.get("BATCH_ITEMS", "400"))
PAUSE = float(os.environ.get("BATCH_SLEEP", "0"))

GOOD = ["great", "good", "fast", "clean", "helpful", "solid", "love", "works", "clear", "cheap"]
BAD = ["slow", "broken", "bad", "crash", "confusing", "expensive", "late", "noisy", "lost", "hate"]
FILL = ["the", "app", "service", "battery", "screen", "update", "team", "delivery", "price", "it", "was", "is", "very", "not"]


def reviews():
    """Deterministic made-up reviews (a linear congruential generator, same on every machine)."""
    x = 12345
    out = []
    for i in range(N):
        words = []
        for _ in range(8 + i % 7):
            x = (x * 1103515245 + 12345) % 2147483648
            pool = (GOOD, BAD, FILL, FILL)[x % 4]
            words.append(pool[(x // 4) % len(pool)])
        out.append({"id": f"r{i:05d}", "text": " ".join(words)})
    return out


def score(text):
    words = text.split()
    s = 0
    for j, w in enumerate(words):
        sign = -1 if j > 0 and words[j - 1] == "not" else 1
        s += sign * ((w in GOOD) - (w in BAD))
    return {"score": s, "label": "positive" if s > 0 else "negative" if s < 0 else "neutral"}


def main():
    items = reviews()
    done = dc.Items("ckpt/scores.jsonl")
    print(f"[{dc.where()}] {len(done)} of {len(items)} already scored", flush=True)
    for k, it in enumerate(done.todo(items, key=lambda r: r["id"])):
        done.mark(it["id"], score(it["text"]))
        if k % 20 == 0:
            dc.save_json("progress.json", {"step": len(done), "total": len(items), "where": dc.where()})
        if PAUSE:
            time.sleep(PAUSE)
    res = done.results()
    rows = [dict(id=it["id"], **res[it["id"]]) for it in items]
    counts = {lab: sum(1 for r in rows if r["label"] == lab) for lab in ("positive", "neutral", "negative")}
    dc.save_json("results/scores.json", rows)
    dc.atomic_write("results/summary.txt", f"scored {len(rows)} reviews: " + ", ".join(f"{k} {v}" for k, v in counts.items()) + "\n")
    dc.save_json("progress.json", {"step": len(items), "total": len(items), "where": dc.where()})
    print(f"[{dc.where()}] done: {json.dumps(counts)}", flush=True)


if __name__ == "__main__":
    main()
