const spec = await (await fetch("https://api.sprites.dev/openapi.json?version=2026-12-01")).json();
const deref = (s, d = 0) => { if (!s || d > 5) return s; if (s.$ref) return deref(spec.components.schemas[s.$ref.split("/").pop()], d + 1); if (Array.isArray(s)) return s.map((x) => deref(x, d + 1)); if (typeof s === "object") return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "object" ? deref(v, d + 1) : v])); return s; };
for (const [p, m] of [["/v1/sprites/{name}/services/{service_name}", "put"], ["/v1/sprites/{name}/exec", "post"], ["/v1/sprites/{name}/keep-awake", "post"], ["/v1/sprites/{name}", "put"]]) {
  const op = spec.paths[p]?.[m];
  console.log("SCHEMA", m.toUpperCase(), p, JSON.stringify(deref(op?.requestBody?.content?.["application/json"]?.schema)).slice(0, 5000));
}
