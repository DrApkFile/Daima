// Live probe of the Sprites 2 API with the saved org token. Never prints the token.
const token = (process.env.SPRITES_TOKEN || process.env.SPRITE_TOKEN || "").trim();
const org = (process.env.SPRITES_ORG || "").trim();
const API = "https://api.sprites.dev/v1";
const H = { Authorization: `Bearer ${token}`, "Sprites-Api-Version": "2026-12-01" };
console.log(JSON.stringify({ tokenPrefix: token.slice(0, 4), tokenLength: token.length, orgSet: org.length > 0 }));

const spec = await (await fetch(`${API.replace("/v1", "")}/openapi.json?version=2026-12-01`)).json();
const paths = Object.entries(spec.paths || {}).map(([p, ops]) => `${Object.keys(ops).join(",").toUpperCase()} ${p}`);
console.log("PATHS", JSON.stringify(paths));
for (const want of ["/v1/sprites/{name}/checkpoints", "/v1/sprites/{name}/keep-awake", "/v1/sprites/{name}", "/v1/sprites", "/v1/sprites/{name}/exec", "/v1/sprites/{name}/fs/write"]) {
  const ops = spec.paths?.[want] || spec.paths?.[want.replace("/v1", "")];
  if (!ops) continue;
  for (const [m, op] of Object.entries(ops)) {
    const body = op.requestBody?.content?.["application/json"]?.schema;
    console.log("OP", m.toUpperCase(), want, JSON.stringify(op.summary || ""), JSON.stringify(body || op.parameters || null).slice(0, 1500));
  }
}
console.log(JSON.stringify({ c5: token.charCodeAt(5), c4: token.charCodeAt(4), idxFm2: token.indexOf("fm2_"), idxFm1: token.indexOf("fm1"), hasSpace: /\s/.test(token) }));
const bare = token.slice(token.indexOf("fm")).trim();
console.log(JSON.stringify({ startsWithFlyV1Space: /^FlyV1\s/.test(token), bareFm2: bare.startsWith("fm2_"), commaParts: bare.split(",").length }));
for (const [label, value] of [["as-is", token], ["Bearer as-is", `Bearer ${token}`], ["Bearer bare", `Bearer ${bare}`], ["FlyV1 bare", `FlyV1 ${bare}`]]) {
  const r = await fetch(`${API}/sprites`, { headers: { Authorization: value, "Sprites-Api-Version": "2026-12-01" } });
  console.log("LIST", label, r.status, (await r.text()).slice(0, 300));
}
for (const [label, value] of [["FlyV1 bare", `FlyV1 ${bare}`], ["Bearer bare", `Bearer ${bare}`]]) {
  for (const path of ["/organizations", "/tokens/self", `/sprites?org=${encodeURIComponent(org)}`, `/organizations/${encodeURIComponent(org)}`]) {
    const r = await fetch(`${API}${path}`, { headers: { Authorization: value, "Sprites-Api-Version": "2026-12-01" } });
    console.log("TRY", label, path.replace(org, "<org>"), r.status, (await r.text()).replaceAll(org, "<org>").slice(0, 300));
  }
}
const conn = await fetch(`${API}/connectors`, { headers: H }).catch((e) => ({ status: String(e) }));
console.log("CONNECTORS", conn.status, typeof conn.text === "function" ? (await conn.text()).slice(0, 800) : "");
