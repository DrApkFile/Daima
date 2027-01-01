// Records Daima's live judge page on the Fly.io Sprite, scene by scene, and writes frames plus scene marks.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const URL = process.env.SITE || "https://daima-daima-live-cao2h.sprites.app/";
const W = 1280, H = 720;
mkdirSync("video/out/frames", { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const frames = [];
const cdp = await ctx.newCDPSession(page);
cdp.on("Page.screencastFrame", async (f) => {
  const name = `video/out/frames/f${String(frames.length).padStart(6, "0")}.jpg`;
  writeFileSync(name, Buffer.from(f.data, "base64"));
  frames.push({ name: name.replace("video/out/", ""), t: f.metadata.timestamp });
  try { await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }); } catch {}
});
await page.goto(URL, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(2000);
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
const t0 = Date.now() / 1000;
const marks = [];
const mark = (name) => { marks.push({ name, t: Date.now() / 1000 - t0 }); console.log("mark", name, marks.at(-1).t.toFixed(1)); };
const pause = (ms) => page.waitForTimeout(ms);
// Instant scrolls: smooth scrolling does not reliably reach the recorded frames in headless Chromium.
const scroll = async (sel, block = "start") => { await page.evaluate(([s, b]) => document.querySelector(s)?.scrollIntoView({ behavior: "instant", block: b }), [sel, block]); await pause(900); };

mark("hook");
await pause(5000);
mark("command");            // shown as a terminal card in build.py
await pause(1000);
mark("running");
await scroll("#lap", "center");
await page.click("#go");
await page.waitForFunction(() => !document.querySelector("#plug")?.hasAttribute("disabled"), null, { timeout: 60000 });
await pause(7000);
mark("plug");
await page.click("#plug").catch(() => {});   // it also pulls itself after 15 s
await page.waitForFunction(() => (document.querySelector("#sprWhat")?.textContent || "").length > 0 && document.querySelector("#sprStep")?.textContent !== "–", null, { timeout: 90000 });
await pause(6000);
// The verdict box still shows the previous run's result until this run ends, so wait for this run's finish
// (the Sprite running the job stays in the "plug" scene), then start the verdict scene on the result itself.
await page.waitForFunction(() => (document.querySelector("#sprWhat")?.textContent || "").includes("Finished"), null, { timeout: 150000 });
await pause(1200);
mark("verdict");
await scroll("#verdict", "center");
await pause(5000);
mark("box");
await page.waitForFunction(() => (document.querySelector("#tl")?.textContent || "").includes("uploaded to Box"), null, { timeout: 60000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll("h2")].find((h) => h.textContent.includes("What just happened"))?.scrollIntoView({ behavior: "instant", block: "start" }));
await pause(900);
await pause(6000);
mark("fence");
await scroll("#lap", "center");
await pause(6000);
mark("numbers");
await page.evaluate(() => [...document.querySelectorAll("h2")].find((h) => h.textContent.includes("real remote laptop"))?.scrollIntoView({ behavior: "instant", block: "start" }));
await pause(7000);
mark("end_line");
await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
await pause(4000);
mark("end");
await cdp.send("Page.stopScreencast");
writeFileSync("video/out/marks.json", JSON.stringify({ t0, marks, frames }, null, 1));
await browser.close();
console.log("frames", frames.length);
