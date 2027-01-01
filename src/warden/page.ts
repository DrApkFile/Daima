// The public page: the judge's "Pull the plug" demo first, then the numbers, then the real laptop's
// timeline. Bold colour bands and big type; same ids and script as page-classic.ts (served at /classic).
// Plain HTML and one small script (no template literals inside, so this file stays one string).
import { RECORDED as R } from "./recorded.js";

const s1 = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

export function renderPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Daima: pull the plug, the job keeps going</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Crect width='96' height='96' rx='22' fill='%23111'/%3E%3Cpath d='M52 14 28 52h16l-4 30 26-40H50z' fill='%23ffc21a'/%3E%3C/svg%3E">
<meta name="description" content="When the power goes, your running job moves to a Fly.io Sprite and finishes with the same answer.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;700;800;900&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
<style>
:root{--ink:#111111;--paper:#ffffff;--amber:#ffc21a;--coral:#ff5a3c;--lime:#d9f45c;--sky:#c9e7ff;--mute:#5b5b5b;--line:#e6e6e6}
*{box-sizing:border-box}
body{margin:0;font-family:Archivo,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--paper);color:var(--ink);line-height:1.45;-webkit-font-smoothing:antialiased}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}
header{position:sticky;top:0;z-index:10;background:var(--paper);border-bottom:1px solid var(--line)}
header .wrap{display:flex;align-items:center;justify-content:space-between;height:64px}
.brand{display:flex;align-items:center;gap:10px;font-weight:900;font-size:22px;letter-spacing:-.03em;color:var(--ink);text-decoration:none}
.brand svg{width:30px;height:30px}
nav{display:flex;gap:8px;align-items:center}
nav a{color:var(--ink);text-decoration:none;font-weight:600;font-size:15px;padding:8px 12px}
.pill{display:inline-flex;align-items:center;justify-content:center;border-radius:999px;border:2px solid var(--ink);padding:10px 20px;font-weight:700;text-decoration:none;color:var(--ink);background:transparent}
.pill.solid{background:var(--ink);color:var(--paper)}
.band{padding:64px 0}.hero.band{padding:40px 0 48px}
.hero{background:var(--amber)}
.kick{font-weight:800;letter-spacing:.14em;text-transform:uppercase;font-size:13px;margin:0 0 14px}
h1{font-weight:900;font-size:clamp(40px,6vw,80px);line-height:.95;letter-spacing:-.045em;margin:0 0 20px}
.lede{font-size:clamp(16px,1.5vw,19px);max-width:78ch;margin:0 0 26px}
.stage{display:grid;grid-template-columns:1fr auto 1fr;gap:16px;align-items:stretch}
.card{background:var(--paper);border:2px solid var(--ink);border-radius:24px;padding:22px;position:relative;transition:background .35s,color .35s,opacity .35s,transform .35s}
.card.on{background:var(--ink);color:var(--paper);transform:translateY(-3px)}
.card.on .what{color:#e9e9e9}.card.on .bar{background:#333}.card.on .bar i{background:var(--amber)}.card.on h3{color:var(--amber)}
.card.dead{opacity:.45}
.card h3{margin:0;font-size:13px;letter-spacing:.14em;text-transform:uppercase;font-weight:800;display:flex;align-items:center;gap:8px}
.card h3:before{content:"";width:10px;height:10px;border-radius:50%;background:currentColor;opacity:.25}
.card.beat h3:before{background:var(--coral);opacity:1;animation:beat 1s ease-in-out infinite}
@keyframes beat{0%,100%{transform:scale(1)}15%{transform:scale(1.5)}30%{transform:scale(1)}45%{transform:scale(1.35)}}
.card .big{font-size:clamp(40px,5vw,64px);font-weight:900;letter-spacing:-.04em;font-variant-numeric:tabular-nums;margin:10px 0 4px;line-height:1}
.card .what{color:#333;font-size:15px;min-height:44px}
.bar{height:12px;background:#f0f0f0;border-radius:999px;overflow:hidden;margin-top:14px}.bar i{display:block;height:100%;width:0;background:var(--ink);transition:width .4s}
.arrow{display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:900}
.controls{display:flex;gap:12px;flex-wrap:wrap;margin:26px 0 10px}
button{font:inherit;font-weight:800;border-radius:999px;border:2px solid var(--ink);padding:16px 28px;cursor:pointer;font-size:18px;transition:transform .15s}
button:hover:not(:disabled){transform:translateY(-2px)}
#go{background:var(--ink);color:var(--paper)}#plug{background:var(--coral);color:var(--ink)}
button:disabled{opacity:.35;cursor:not-allowed}
.say{min-height:26px;font-size:17px;font-weight:500;margin:6px 0 0}
.verdict{margin-top:22px;padding:22px 24px;border-radius:24px;background:var(--lime);border:2px solid var(--ink);display:none}
.verdict.bad{background:#ffd6cf}
.verdict b{font-size:clamp(22px,2.6vw,30px);font-weight:900;letter-spacing:-.02em}.verdict .nums{display:flex;gap:34px;flex-wrap:wrap;margin-top:12px;font-size:14px;font-weight:600}
.verdict .nums span b{display:block;font-size:clamp(26px,3vw,36px);font-weight:900;font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.note{color:#3a3a3a;font-size:14px;margin:18px 0 0;max-width:80ch}
h2{font-weight:900;font-size:clamp(32px,4.6vw,60px);line-height:1;letter-spacing:-.04em;margin:0 0 26px;max-width:18ch}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 28px}
.stat{border-top:2px solid currentColor;padding:14px 0 18px}.stat b{display:block;font-size:clamp(34px,4vw,52px);font-weight:900;letter-spacing:-.04em;font-variant-numeric:tabular-nums;line-height:1.05}.stat span{font-size:14px;font-weight:600;opacity:.8}
.dark{background:var(--ink);color:var(--paper)}.dark .note{color:#cfcfcf}.dark h2 em{color:var(--amber);font-style:normal}
.sky{background:var(--sky)}
ol{list-style:none;padding:0;margin:0;border-top:2px solid var(--ink)}
li{display:grid;grid-template-columns:124px 1fr;gap:14px;padding:12px 0;border-bottom:1px solid var(--line);font-size:15px}
li time{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:13px;color:var(--mute);font-variant-numeric:tabular-nums;padding-top:2px}
li.box{background:var(--lime);border-bottom-color:var(--ink);font-weight:700;padding-left:12px;padding-right:12px;border-radius:12px;margin:4px 0}
li.box span:before{content:"BOX";display:inline-block;background:var(--ink);color:var(--lime);font-size:11px;font-weight:900;letter-spacing:.12em;padding:3px 8px;border-radius:999px;margin-right:10px;vertical-align:2px}
details{margin-top:26px}summary{cursor:pointer;font-weight:700;font-size:16px}
details ol{margin-top:14px}
.rise{transform:translateY(14px);transition:transform .5s ease}.rise.in{transform:none}
footer{background:var(--ink);color:#d8d8d8;padding:40px 0 48px;font-size:14px}
footer b{color:var(--paper)}footer a{color:var(--amber)}
@media (max-width:760px){.stage{grid-template-columns:1fr}.arrow{transform:rotate(90deg);font-size:28px}nav a:not(.pill){display:none}.band{padding:44px 0}li{grid-template-columns:1fr;gap:2px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.rise{transform:none}}
</style></head><body>
<header><div class="wrap"><a class="brand" href="#top"><svg viewBox="0 0 96 96" aria-hidden="true"><rect width="96" height="96" rx="22" fill="#111"/><path d="M52 14 28 52h16l-4 30 26-40H50z" fill="#ffc21a"/></svg>Daima</a>
<nav><a href="#numbers">Numbers</a><a href="#happened">What happened</a><a class="pill" href="https://github.com/DrApkFile/Daima">Code</a><a class="pill solid" href="#try">Try it</a></nav></div></header>
<main id="top">
<section class="band hero" id="try"><div class="wrap">
<p class="kick">Daima · Fly.io Hack-mas</p>
<h1>Pull the plug.<br>Watch the job move.</h1>
<p class="lede">In Lagos the power goes without warning, and a laptop running a long job dies with it. Daima watches the job from a Fly.io Sprite; when the laptop goes quiet, the Sprite takes the job from its last checkpoint and finishes it with exactly the same answer, then puts the results in Box through the Sprites Box connector.</p>
<div class="stage">
 <div class="card" id="lap"><h3>Laptop</h3><div class="big" id="lapStep">–</div><div class="what" id="lapWhat">Waiting for you to start a job.</div><div class="bar"><i id="lapBar"></i></div></div>
 <div class="arrow">→</div>
 <div class="card" id="spr"><h3>Fly.io Sprite</h3><div class="big" id="sprStep">–</div><div class="what" id="sprWhat">Watching for heartbeats.</div><div class="bar"><i id="sprBar"></i></div></div>
</div>
<div class="controls"><button id="go">Start a job</button><button id="plug" disabled>Pull the plug</button></div>
<p class="say" id="say">A real training job (logistic regression, 400 steps) runs on the laptop and saves a checkpoint every 20 steps.</p>
<div class="verdict" id="verdict"><b id="vHead"></b><div class="nums" id="vNums"></div></div>
<p class="note">Honest note: so you can trigger it, the laptop here is a separate process on this same Sprite, running Daima's real laptop agent over HTTP. Pulling the plug kills its whole process group, job and heartbeats together. Handovers with a real remote machine as the laptop (a GitHub Actions runner) are recorded in the project's runs file.</p>
</div></section>

<section class="band" id="happened"><div class="wrap rise">
<h2>What just happened</h2>
<ol id="tl"><li><span>Start a job to see each step here.</span></li></ol>
</div></section>

<section class="band sky" id="numbers"><div class="wrap rise">
<h2>Every handover judges have triggered here</h2>
<div class="stats" id="stats"><div class="stat"><b>–</b><span>loading</span></div></div>
</div></section>

<section class="band dark"><div class="wrap rise">
<h2>Handovers with a real remote laptop (recorded)</h2>
<div class="stats">
 <div class="stat"><b>${R.identical} / ${R.runs}</b><span>same answer as uninterrupted</span></div>
 <div class="stat"><b>${s1(R.silenceMs.p50)}</b><span>last heartbeat to takeover, median (grace ${s1(R.takeoverAfterMs)})</span></div>
 <div class="stat"><b>${s1(R.silenceMs.p95)}</b><span>last heartbeat to takeover, slowest of ${R.runs}</span></div>
 <div class="stat"><b>${R.stepsRedoneMax ?? "–"}</b><span>most steps redone (of 1,200)</span></div>
 <div class="stat"><b>${R.spriteSecondsP50 === null ? "–" : R.spriteSecondsP50 + " s"}</b><span>Sprite time per handover, median</span></div>
</div>
<p class="note">A GitHub Actions runner played the laptop, talking to this Sprite over the internet with the production 45-second grace period; the power was cut at ${R.runs} different moments. Source: ${R.file} (${R.when.slice(0, 10)}, commit ${R.commit}).</p>
</div></section>

<section class="band"><div class="wrap rise">
<h2>The real laptop's watch</h2>
<details><summary id="realSum">Timeline of the last real job this Sprite watched</summary><ol id="real"></ol></details>
</div></section>
</main>
<footer><div class="wrap"><b>Daima</b> ("always" in Swahili). The laptop agent, the warden and the lease that fences out a late laptop are the same code on this page and on a real machine. Nigeria's national grid collapsed 12 times in 2024 (ThisDay). <a href="https://github.com/DrApkFile/Daima">Code on GitHub</a> · <a href="/classic">Previous look</a></div></footer>
<script>
var $=function(id){return document.getElementById(id)};
var esc=function(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})};
var fmt=function(t){return new Date(t).toLocaleTimeString()};
var secs=function(ms){return ms==null?"–":(ms/1000).toFixed(1)+" s"};
var last=null;
function post(path){return fetch(path,{method:"POST"}).then(function(r){return r.json().then(function(j){if(!r.ok)$("say").textContent=j.error||"Something went wrong.";return j})})}
$("go").onclick=function(){$("go").disabled=true;post("try/start").then(draw)};
$("plug").onclick=function(){$("plug").disabled=true;post("try/plug").then(draw)};
function bar(id,p){$(id).style.width=(p&&p.total?Math.round(100*p.step/p.total):0)+"%"}
function draw(){
 return fetch("try/state.json",{cache:"no-store"}).then(function(r){return r.json()}).then(function(s){
  last=s;var ph=s.phase,run=s.run||{},lp=s.laptop.progress,sp=s.sprite.progress,cfg=s.config;
  var busy=ph==="laptop"||ph==="cut"||ph==="sprite";
  $("go").disabled=busy||s.limits.cooldownLeftMs>0||s.limits.runsToday>=s.limits.dailyCap;
  $("plug").disabled=ph!=="laptop";
  $("lap").className="card"+(ph==="laptop"?" on beat":"")+(ph==="cut"||ph==="sprite"||(ph==="done"&&run.outcome==="handover")?" dead":"");
  $("spr").className="card"+(ph==="sprite"?" on":"");
  $("lapStep").textContent=lp?"step "+lp.step:"–";bar("lapBar",lp);
  $("sprStep").textContent=(ph==="sprite"||ph==="done")&&sp&&sp.where==="sprite"?"step "+sp.step:"–";bar("sprBar",sp&&sp.where==="sprite"?sp:null);
  var auto=run.startedAt?Math.max(0,Math.ceil((run.startedAt+cfg.autoPlugMs-s.now)/1000)):null;
  if(ph==="idle"){$("lapWhat").textContent="Waiting for you to start a job.";$("sprWhat").textContent="Watching for heartbeats."}
  if(ph==="laptop"){$("lapWhat").textContent="Running. Heartbeat every second; checkpoint "+(s.sprite.committedSeq||0)+" copied to the Sprite.";$("sprWhat").textContent="Holding checkpoint "+(s.sprite.committedSeq||0)+". Laptop is alive.";$("say").textContent="Pull the plug whenever you like (it pulls itself in "+auto+" s)."}
  if(ph==="cut"){var q=s.sprite.lastBeatAt?Math.max(0,cfg.takeoverAfterMs-(s.now-s.sprite.lastBeatAt)):cfg.takeoverAfterMs;$("lapWhat").textContent="Power cut. The job and its heartbeats died at step "+(run.stepAtCut==null?"?":run.stepAtCut)+".";$("sprWhat").textContent="No heartbeat. Taking over in "+(q/1000).toFixed(1)+" s unless the laptop speaks.";$("say").textContent="The Sprite waits out a short grace period, so a blip in the network isn't mistaken for a power cut."}
  if(ph==="sprite"){$("lapWhat").textContent="Dead. If it came back now it would be fenced out and stop its own copy.";$("sprWhat").textContent="Took over from checkpoint "+(run.checkpointAtCut||0)+" (step "+run.resumedFromStep+"). Running.";$("say").textContent="Same job, same files, carried on from the last checkpoint."}
  if(ph==="done"||ph==="failed"||ph==="timeout"){
   var ok=run.outcome==="handover"&&run.identical;
   $("verdict").style.display="block";$("verdict").className="verdict"+(ok?"":" bad");
   $("vHead").textContent=ok?"Same answer as an uninterrupted run ✓":(run.outcome==="handover"?"Finished, but the answer differs from the reference":"This run did not finish: "+(run.outcome||ph));
   $("vNums").innerHTML=run.outcome==="handover"?"<span><b>"+secs(run.takeoverDelayMs)+"</b>plug to takeover</span><span><b>"+(run.stepsRedone==null?"–":run.stepsRedone)+"</b>steps redone</span><span><b>"+(run.spriteSeconds==null?"–":run.spriteSeconds+" s")+"</b>on the Sprite</span><span><b>"+esc((run.sha256||"").slice(0,12))+"…</b>sha256 of the weights</span>":"";
   if(run.outcome==="handover")$("lapWhat").textContent="Power was cut at step "+(run.stepAtCut==null?"?":run.stepAtCut)+". It never finished the job.";
   if(ph==="done"){$("sprWhat").textContent=run.outcome==="handover"?"Finished the job and went back to watching.":"";$("say").textContent=s.limits.cooldownLeftMs>0?"You can run it again in a few seconds.":"Run it again: pull the plug at a different moment."}
  } else $("verdict").style.display="none";
  var tl=(s.timeline||[]).slice().reverse();
  $("tl").innerHTML=tl.length?tl.map(function(e){var box=/uploaded to Box/.test(e.detail);return "<li"+(box?" class='box'":"")+"><time>"+fmt(e.at)+"</time><span>"+esc(e.detail)+"</span></li>"}).join(""):"<li><span>Start a job to see each step here.</span></li>";
 }).catch(function(){})}
function stats(){fetch("runs.json",{cache:"no-store"}).then(function(r){return r.json()}).then(function(x){
 $("stats").innerHTML=[[x.handovers,"handovers triggered here"],[x.handovers?x.identical+" / "+x.handovers:"–","same answer as uninterrupted"],[secs(x.takeoverDelayMs.p50),"plug to takeover, median"],[secs(x.takeoverDelayMs.p95),"plug to takeover, p95"],[secs(x.takeoverAfterMs),"grace period (demo setting)"]].map(function(a){return "<div class='stat'><b>"+esc(a[0])+"</b><span>"+esc(a[1])+"</span></div>"}).join("")}).catch(function(){})}
function real(){fetch("timeline.json",{cache:"no-store"}).then(function(r){return r.json()}).then(function(r){
 $("realSum").textContent="Timeline of the last real job this Sprite watched ("+r.owner+")";
 $("real").innerHTML=(r.timeline||[]).slice().reverse().map(function(e){var box=/uploaded to Box/.test(e.detail);return "<li"+(box?" class='box'":"")+"><time>"+new Date(e.at).toLocaleString()+"</time><span>"+esc(e.detail)+"</span></li>"}).join("")||"<li><span>No real job yet.</span></li>"}).catch(function(){})}
draw();stats();real();
if("IntersectionObserver" in window){var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}})},{threshold:.12});document.querySelectorAll(".rise").forEach(function(el){io.observe(el)})}else document.querySelectorAll(".rise").forEach(function(el){el.classList.add("in")});
setInterval(function(){draw();if(last&&(last.phase==="done"||last.phase==="idle"))stats()},700);
setInterval(real,15000);
</script>
</body></html>`;
}
