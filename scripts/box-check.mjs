// One small upload test through the Sprite's Box connector, to see Box's own answer when an upload is refused.
// Puts one tiny text file, daima-upload-check.txt, in the Daima folder. Prints no secret.
const token = (process.env.SPRITES_TOKEN || "").trim();
const API = "https://api.sprites.dev/v1";
const H = { Authorization: `Bearer ${token}`, "Sprites-Api-Version": "2026-12-01", "Content-Type": "application/json" };
const name = process.env.SPRITE || "daima-daima-live";
const py = String.raw`
import json, urllib.request, uuid
d = json.load(urllib.request.urlopen("http://sprite.internal/v1/gateway/list"))
g = next(c["gateway_base_url"] for c in d["connections"] if c["provider"] == "box")
items = json.load(urllib.request.urlopen(g + "/2.0/folders/0/items?limit=1000"))
fid = next((e["id"] for e in items.get("entries", []) if e.get("name") == "Daima" and e.get("type") == "folder"), None)
print("DAIMA_FOLDER", bool(fid))
def up(path):
    b = uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"attributes\"\r\n\r\n" + json.dumps({"name": "daima-upload-check.txt", "parent": {"id": fid or "0"}}) + f"\r\n--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"daima-upload-check.txt\"\r\nContent-Type: text/plain\r\n\r\nDaima upload check\r\n--{b}--\r\n").encode()
    req = urllib.request.Request(g + path, data=body, method="POST", headers={"Content-Type": f"multipart/form-data; boundary={b}"})
    try:
        r = urllib.request.urlopen(req); print(path, r.status, r.read()[:300])
    except urllib.error.HTTPError as e:
        print(path, e.code, e.read()[:600])
up("/upload/files/content")
up("/api/2.0/files/content")
`;
const r = await fetch(`${API}/sprites/${name}/exec`, { method: "POST", headers: H, body: JSON.stringify({ argv: ["python3", "-c", py], timeout_ms: 60000, stream: false }) });
const t = await r.text();
const out = t.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x && (x.stdout || x.stderr)).map((x) => (x.stdout ?? "") + (x.stderr ?? "")).join("");
console.log(r.status, out.replace(/gateway\/box\/[A-Za-z0-9_-]+/g, "gateway/box/<id>").slice(0, 3000));
