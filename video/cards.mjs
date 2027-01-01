// Renders the terminal card (the real command from the README) and the end card as 1280x720 PNGs.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("video/out", { recursive: true });
const base = "margin:0;width:1280px;height:720px;display:flex;align-items:center;justify-content:center;font-family:Inter,DejaVu Sans,sans-serif;";
const command = `<html><body style="${base}background:#0a0f1c;color:#f2eee6"><div style="width:980px;background:#111a2d;border:1px solid #24314f;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.4);overflow:hidden">
<div style="padding:12px 16px;background:#18233b;display:flex;gap:8px"><i style="width:12px;height:12px;border-radius:50%;background:#ef4444;display:block"></i><i style="width:12px;height:12px;border-radius:50%;background:#f59e0b;display:block"></i><i style="width:12px;height:12px;border-radius:50%;background:#22c55e;display:block"></i></div>
<pre style="margin:0;padding:34px 36px;font:30px/1.6 'DejaVu Sans Mono',monospace"><span style="color:#64748b">$</span> python train.py
<span style="color:#64748b">$</span> <span style="color:#ffb000;font-weight:700">daima run --</span> python train.py
<span style="color:#3ddc97">daima</span>  heartbeat every 5 s, checkpoint every 10 s → your Sprite</pre></div></body></html>`;
const end = `<html><body style="${base}background:#0a0f1c;color:#f2eee6"><div style="text-align:center"><svg width="96" height="96" viewBox="0 0 96 96" style="display:block;margin:0 auto 14px"><rect width="96" height="96" rx="22" fill="#111a2d" stroke="#24314f"/><path d="M52 14 28 52h16l-4 30 26-40H50z" fill="#ffb000"/></svg><div style="font-size:72px;font-weight:800;letter-spacing:-.02em">Daima</div><div style="font-size:26px;color:#c9c3b8;margin-top:8px">When the light goes, the job keeps going.</div>
<div style="margin-top:36px;font-size:22px;line-height:1.8"><div>Try it: <b>daima-daima-live-cao2h.sprites.app</b></div><div>Code: <b>github.com/DrApkFile/Daima</b></div></div>
<div style="margin-top:28px;display:inline-block;background:#111a2d;color:#ffb000;border:1px solid #24314f;padding:10px 18px;border-radius:6px;font-size:18px;font-weight:600">Built on Fly.io Sprites · Box connector · Fly.io Hack-mas 2026</div></div></body></html>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
for (const [name, html] of [["command", command], ["endcard", end]]) { await p.setContent(html); await p.screenshot({ path: `video/out/${name}.png` }); }
await b.close();
