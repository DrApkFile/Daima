// Diagnoses the Daima Sprite: services, logs, node, and whether the warden answers inside and outside.
const token = (process.env.SPRITES_TOKEN || "").trim();
const API = "https://api.sprites.dev/v1";
const H = { Authorization: `Bearer ${token}`, "Sprites-Api-Version": "2026-12-01" };
const name = process.env.SPRITE || "daima-daima-live";
// (SVC LOG below is the warden's own stderr; it never prints the secret.)
const get = async (p) => { const r = await fetch(API + p, { headers: H }); return `${r.status} ${(await r.text()).slice(0, 1500)}`; };
const exec = async (cmd, user) => {
  const r = await fetch(`${API}/sprites/${name}/exec`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ argv: ["/bin/sh", "-lc", cmd], timeout_ms: 60000, stream: false, ...(user ? { user } : {}) }) });
  const t = await r.text();
  const outs = t.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x && (x.stdout || x.stderr || "exit_status" in x));
  return `${r.status} ${outs.map((x) => (x.stdout ?? "") + (x.stderr ?? "")).join("").slice(0, 2500) || t.slice(-1500)}`;
};
const list = JSON.parse((await (await fetch(`${API}/sprites`, { headers: H })).text()));
const org = list.org?.name ?? list.name;
console.log("SPRITES", JSON.stringify((list.sprites || []).map((s) => s.name)));
const redact = (t) => t.replaceAll(org, "<org>").replace(/DAIMA_SECRET=[^ "\\]+/g, "DAIMA_SECRET=<redacted>");
console.log("INFO", redact(await get(`/sprites/${name}`)).slice(0, 600));
console.log("SERVICES", redact(await get(`/sprites/${name}/services`)));
console.log("SVC LOG", (await get(`/sprites/${name}/services/http/logs`)).slice(-1500));
console.log("NODE", await exec("command -v node; node --version; command -v python3; python3 --version; ls -la /home/sprite/daima | head"));
console.log("GATEWAY", (await exec(`curl -s -m 10 http://sprite.internal/v1/gateway/list | python3 -c 'import json,sys; d=json.load(sys.stdin); print(json.dumps({"connections":[{"provider":c.get("provider"),"has_gateway":bool(c.get("gateway_base_url")),"usage":(c.get("usage_snippet") or "")[:300]} for c in d.get("connections",[])],"restricted":[{"provider":c.get("provider"),"why":c.get("access_reason")} for c in d.get("restricted",[])],"box_available":[c.get("provider") for c in d.get("available",[]) if "box" in (c.get("provider") or "")]}))'`)).slice(0, 3000));
console.log("BOX LIST CODE", (await exec(`G=$(curl -s -m 10 http://sprite.internal/v1/gateway/list | python3 -c "import json,sys; d=json.load(sys.stdin); print(next((c['gateway_base_url'] for c in d.get('connections',[]) if c.get('provider')=='box'),''))"); [ -n "$G" ] && curl -s -m 15 -o /dev/null -w "%{http_code}" "$G/2.0/folders/0/items?limit=1" || echo no-gateway`)).replace(/\n/g, " "));
console.log("NODE FETCH AS SERVICE", (await exec(`cd /home/sprite/daima && set -a && . ./env && set +a && node -e "fetch('http://sprite.internal/v1/gateway/list').then(r=>r.json()).then(d=>console.log(JSON.stringify({c:(d.connections||[]).map(x=>x.provider),r:(d.restricted||[]).map(x=>[x.provider,x.access_reason])})))" 2>&1 | sed -E "s/DAIMA_SECRET=[^ ]+/<r>/"`)).replace(/\n/g, " "));
console.log("GATEWAY AS SPRITE USER", (await exec(`id -un; curl -s -m 10 http://sprite.internal/v1/gateway/list | head -c 1200`, "sprite")).slice(0, 1500));
console.log("GATEWAY AS DEFAULT", (await exec(`id -un; curl -s -m 10 http://sprite.internal/v1/gateway/list | head -c 1200`)).slice(0, 1500));
console.log("LOCAL HEALTH", await exec("curl -s -m 5 localhost:8080/healthz; echo; curl -s -m 5 localhost:8081/timeline.json | head -c 200"));
const info = JSON.parse((await (await fetch(`${API}/sprites/${name}`, { headers: H })).text()));
const url = `${(info.url ?? info.services?.http?.public_url ?? "").replace(/\/$/, "")}/healthz`;
const r = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch((e) => ({ status: String(e) }));
console.log("PUBLIC HEALTH", r.status, typeof r.text === "function" ? (await r.text()).slice(0, 300) : "");
