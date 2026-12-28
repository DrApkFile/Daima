"""A small but real training job: logistic regression on 2,000 synthetic points, plain Python.

It does what any long job needs to survive a power cut with Daima:
  - saves a checkpoint every few steps, atomically (write a temp file, then rename),
  - resumes from that checkpoint when DAIMA_RESUME=1,
  - is deterministic, so a run that was interrupted and moved must end with exactly the same weights.

It uses only + - * / (no math.exp), because those give the same bits on every machine, while maths
libraries can differ in the last digit between a laptop and a Sprite.
"""
import json, os, random, signal, sys, time

STEPS = int(os.environ.get("TRAIN_STEPS", "3000"))
SLEEP = float(os.environ.get("TRAIN_SLEEP", "0.01"))
EVERY = int(os.environ.get("TRAIN_CKPT_EVERY", "50"))
CKPT = "ckpt/latest.json"
WHERE = os.environ.get("DAIMA_WHERE", "local")


def data():
    rng = random.Random(7)
    pts = []
    for _ in range(2000):
        x1, x2 = rng.uniform(-3, 3), rng.uniform(-3, 3)
        y = 1 if (1.7 * x1 - 0.9 * x2 + 0.4 + rng.gauss(0, 0.6)) > 0 else 0
        pts.append((x1, x2, y))
    return pts


def save_json(path, obj):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def main():
    pts = data()
    state = {"step": 0, "w": [0.0, 0.0, 0.0], "history": []}
    if os.environ.get("DAIMA_RESUME") == "1" and os.path.exists(CKPT):
        with open(CKPT) as f:
            state = json.load(f)
        print(f"[{WHERE}] resumed at step {state['step']}", flush=True)
    else:
        print(f"[{WHERE}] starting fresh", flush=True)

    def stop(_sig, _frm):
        save_json(CKPT, state)
        print(f"[{WHERE}] stopped at step {state['step']}, checkpoint saved", flush=True)
        sys.exit(0 if WHERE == "sprite" else 143)

    signal.signal(signal.SIGTERM, stop)

    w = state["w"]
    lr = 0.05
    while state["step"] < STEPS:
        step = state["step"]
        # one pass of mini-batch gradient descent over a fixed, step-dependent batch: deterministic
        rng = random.Random(step)
        batch = [pts[rng.randrange(len(pts))] for _ in range(64)]
        g = [0.0, 0.0, 0.0]
        for x1, x2, y in batch:
            z = w[0] * x1 + w[1] * x2 + w[2]
            p = 0.5 + 0.5 * z / (1 + abs(z))  # a smooth squashing function made of exact operations
            for i, xi in enumerate((x1, x2, 1.0)):
                g[i] += (p - y) * xi / len(batch)
        w = [wi - lr * gi for wi, gi in zip(w, g)]
        state["w"] = w
        state["step"] = step + 1
        if state["step"] % EVERY == 0 or state["step"] == STEPS:
            acc = sum(1 for x1, x2, y in pts if (1 if w[0] * x1 + w[1] * x2 + w[2] > 0 else 0) == y) / len(pts)
            state["history"].append([state["step"], round(acc, 4), WHERE])
            save_json(CKPT, state)
            save_json("progress.json", {"step": state["step"], "total": STEPS, "accuracy": acc, "where": WHERE})
        time.sleep(SLEEP)

    acc = sum(1 for x1, x2, y in pts if (1 if w[0] * x1 + w[1] * x2 + w[2] > 0 else 0) == y) / len(pts)
    save_json("results/model.json", {"weights": [round(x, 12) for x in w], "steps": STEPS, "accuracy": acc})
    with open("results/summary.txt", "w") as f:
        ran = sorted({h[2] for h in state["history"]})
        f.write(f"Trained {STEPS} steps. Accuracy {acc:.4f}. Ran on: {', '.join(ran)}.\n")
    print(f"[{WHERE}] done: accuracy {acc:.4f}", flush=True)


if __name__ == "__main__":
    main()
