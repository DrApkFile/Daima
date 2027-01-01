// The public page: the judge's "Pull the plug" demo first, then the numbers, then the real laptop's
// timeline. Daima's own night/blackout look; same ids and script as page-classic.ts (served at /classic).
// Plain HTML and one small script (no template literals inside, so this file stays one string).
import { RECORDED as R } from "./recorded.js";

const s1 = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

export function renderPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Daima: pull the plug, the job keeps going</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Crect width='96' height='96' rx='22' fill='%231a2440'/%3E%3Cpath d='M52 14 28 52h16l-4 30 26-40H50z' fill='%23ffb000'/%3E%3C/svg%3E">
<meta name="description" content="When the power goes, your running job moves to a Fly.io Sprite and finishes with the same answer.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>
/* Daima's own look: a city at night when the grid drops. Dark "blackout" panels, generator-amber light,
   a status LED per machine, condensed signage type and meter-style numbers. */
:root{--night:#0a0f1c;--panel:#111a2d;--line:#24314f;--amber:#ffb000;--glow:rgba(255,176,0,.22);--green:#3ddc97;--red:#ff4d4d;--text:#eef1f7;--mute:#9aa6bf;--paper:#f2eee6;--ink:#0a0f1c}
*{box-sizing:border-box}
body{margin:0;font-family:"IBM Plex Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--night);color:var(--text);line-height:1.5;-webkit-font-smoothing:antialiased}
.wrap{max-width:1100px;margin:0 auto;padding:0 24px}
.mono,.card .big,.stat b,.verdict .nums span b,li time{font-family:"IBM Plex Mono",ui-monospace,monospace}
header{position:sticky;top:0;z-index:10;background:rgba(10,15,28,.92);backdrop-filter:blur(6px);border-bottom:1px solid var(--line)}
header .wrap{display:flex;align-items:center;justify-content:space-between;height:60px}
.brand{display:flex;align-items:center;gap:10px;font-family:"Barlow Condensed",sans-serif;font-weight:800;font-size:26px;letter-spacing:.02em;text-transform:uppercase;color:var(--text);text-decoration:none}
.brand svg{width:28px;height:28px}
nav{display:flex;gap:6px;align-items:center}
nav a{color:var(--mute);text-decoration:none;font-weight:600;font-size:14px;padding:8px 10px;letter-spacing:.02em}
nav a:hover{color:var(--text)}
nav a.sq{color:var(--night);background:var(--amber);border-radius:6px;padding:8px 14px}
.band{padding:64px 0}
.hero{background:radial-gradient(ellipse at 85% 0%,rgba(255,176,0,.16),transparent 55%),linear-gradient(rgba(36,49,79,.4) 1px,transparent 1px) 0 0/48px 48px,linear-gradient(90deg,rgba(36,49,79,.4) 1px,transparent 1px) 0 0/48px 48px,var(--night);padding:44px 0 52px;border-bottom:1px solid var(--line)}
.kick{font-family:"IBM Plex Mono",monospace;font-size:13px;color:var(--amber);letter-spacing:.08em;margin:0 0 14px}
.kick:before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--amber);box-shadow:0 0 10px var(--amber);margin-right:10px;vertical-align:1px}
h1{font-family:"Barlow Condensed",sans-serif;font-weight:800;text-transform:uppercase;font-size:clamp(44px,6.4vw,84px);line-height:.92;letter-spacing:.005em;margin:0 0 20px}
h1 span{color:var(--amber);text-shadow:0 0 28px var(--glow)}
.lede{font-size:clamp(16px,1.5vw,18px);color:#cdd5e5;max-width:76ch;margin:0 0 30px}
.stage{display:grid;grid-template-columns:1fr auto 1fr;gap:16px;align-items:stretch}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:20px 22px;position:relative;transition:border-color .3s,box-shadow .3s,opacity .3s,filter .3s}
.card.on{border-color:var(--amber);box-shadow:0 0 0 1px var(--amber) inset,0 0 36px var(--glow)}
.card.dead{opacity:.35;filter:grayscale(1)}
.card h3{margin:0;font-family:"IBM Plex Mono",monospace;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--mute);display:flex;align-items:center;gap:10px}
.card h3:before{content:"";width:9px;height:9px;border-radius:50%;background:#3a4664}
.card.on h3:before{background:var(--amber);box-shadow:0 0 8px var(--amber)}
.card.beat h3:before{background:var(--green);box-shadow:0 0 10px var(--green);animation:led 1s steps(2,jump-none) infinite}
@keyframes led{0%{opacity:1}50%{opacity:.25}100%{opacity:1}}
.card .big{font-size:clamp(34px,4.2vw,54px);font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums;margin:12px 0 4px;line-height:1.05}
.card.on .big{color:var(--amber)}
.card .what{color:#c3cbdb;font-size:15px;min-height:46px}
.bar{height:8px;background:#1b2540;border-radius:2px;overflow:hidden;margin-top:14px}.bar i{display:block;height:100%;width:0;background:var(--amber);transition:width .4s}
.arrow{display:flex;align-items:center;justify-content:center;font-family:"IBM Plex Mono",monospace;color:var(--amber);font-size:26px}
.controls{display:flex;gap:12px;flex-wrap:wrap;margin:24px 0 10px}
button{font-family:"Barlow Condensed",sans-serif;font-weight:700;font-size:21px;letter-spacing:.06em;text-transform:uppercase;border-radius:6px;border:0;padding:13px 26px;cursor:pointer;transition:filter .15s,box-shadow .15s}
button:hover:not(:disabled){filter:brightness(1.08)}
#go{background:var(--amber);color:var(--night);box-shadow:0 0 24px var(--glow)}
#plug{background:var(--red);color:#fff}#plug:before{content:"⏻ ";font-weight:800}
button:disabled{opacity:.3;cursor:not-allowed;box-shadow:none}
.say{min-height:26px;font-size:16px;color:#dfe5f1;margin:6px 0 0}
.verdict{margin-top:20px;padding:20px 22px;border-radius:10px;background:rgba(61,220,151,.08);border:1px solid var(--green);display:none}
.verdict.bad{background:rgba(255,77,77,.08);border-color:var(--red)}
.verdict b{font-family:"Barlow Condensed",sans-serif;font-size:clamp(24px,2.6vw,32px);font-weight:800;text-transform:uppercase;letter-spacing:.02em;color:var(--green)}
.verdict.bad b{color:var(--red)}
.verdict .nums{display:flex;gap:34px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--mute)}
.verdict .nums span b{display:block;font-family:"IBM Plex Mono",monospace;text-transform:none;font-size:clamp(22px,2.6vw,30px);font-weight:600;color:var(--text);letter-spacing:-.01em}
.note{color:var(--mute);font-size:13.5px;margin:18px 0 0;max-width:82ch}
h2{font-family:"Barlow Condensed",sans-serif;font-weight:800;text-transform:uppercase;font-size:clamp(30px,3.8vw,48px);line-height:1;letter-spacing:.01em;margin:0 0 24px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px}
.stat{border:1px solid var(--line);border-radius:10px;padding:16px 18px;background:var(--panel)}.stat b{display:block;font-size:clamp(26px,3vw,38px);font-weight:600;font-variant-numeric:tabular-nums;color:var(--amber);line-height:1.1}.stat span{font-size:13.5px;color:var(--mute)}
.paper{background:var(--paper);color:var(--ink)}.paper .stat{background:#fff;border-color:#ddd5c6}.paper .stat b{color:var(--ink)}.paper .stat span,.paper .note{color:#5a6070}
.log{background:#070b15;border:1px solid var(--line);border-radius:10px;padding:8px 18px}
ol{list-style:none;padding:0;margin:0}
li{display:grid;grid-template-columns:118px 1fr;gap:14px;padding:10px 0;border-bottom:1px solid #18213a;font-size:14.5px;color:#d7deea}
li:last-child{border-bottom:0}
li time{font-size:12.5px;color:#6f7c99;font-variant-numeric:tabular-nums;padding-top:2px}
li.box{color:var(--text);font-weight:600;border-left:3px solid var(--amber);padding-left:12px;margin-left:-15px;background:linear-gradient(90deg,rgba(255,176,0,.12),transparent 70%)}
li.box span:before{content:"BOX";display:inline-block;font-family:"IBM Plex Mono",monospace;background:var(--amber);color:var(--night);font-size:11px;font-weight:600;letter-spacing:.1em;padding:2px 7px;border-radius:3px;margin-right:10px;vertical-align:1px}
details{margin-top:6px}summary{cursor:pointer;font-weight:600;color:var(--mute)}
details ol{margin-top:12px}
.rise{transform:translateY(14px);transition:transform .5s ease}.rise.in{transform:none}
footer{border-top:1px solid var(--line);color:var(--mute);padding:36px 0 44px;font-size:14px}
footer b{color:var(--text)}footer a{color:var(--amber)}
@media (max-width:760px){.stage{grid-template-columns:1fr}.arrow{transform:rotate(90deg)}nav a:not(.sq){display:none}.band{padding:44px 0}li{grid-template-columns:1fr;gap:2px}li.box{margin-left:-8px;padding-left:8px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.rise{transform:none}}
</style></head><body>
<header><div class="wrap"><a class="brand" href="#top"><svg viewBox="0 0 96 96" aria-hidden="true"><rect width="96" height="96" rx="22" fill="#1a2440"/><path d="M52 14 28 52h16l-4 30 26-40H50z" fill="#ffb000"/></svg>Daima</a>
<nav><a href="#happened">What happened</a><a href="#numbers">Numbers</a><a href="https://github.com/DrApkFile/Daima">Code</a><a class="sq" href="#try">Try it</a></nav></div></header>
<main id="top">
<section class="band hero" id="try"><div class="wrap">
<p class="kick">DAIMA · FLY.IO HACK-MAS</p>
<h1>Pull the plug.<br><span>Watch the job move.</span></h1>
<p class="lede">In Lagos the power goes without warning, and a laptop running a long job dies with it. Daima watches the job from a Fly.io Sprite; when the laptop goes quiet, the Sprite takes the job from its last checkpoint and finishes it with exactly the same answer, then puts the results in Box through the Sprites Box connector.</p>
<div class="stage">
 <div class="card" id="lap"><h3>Laptop</h3><div class="big" id="lapStep">–</div><div class="what" id="lapWhat">Waiting for you to start a job.</div><div class="bar"><i id="lapBar"></i></div></div>
 <div class="arrow">⟶</div>
 <div class="card" id="spr"><h3>Fly.io Sprite</h3><div class="big" id="sprStep">–</div><div class="what" id="sprWhat">Watching for heartbeats.</div><div class="bar"><i id="sprBar"></i></div></div>
</div>
<div class="controls"><button id="go">Start a job</button><button id="plug" disabled>Pull the plug</button></div>
<p class="say" id="say">A real training job (logistic regression, 400 steps) runs on the laptop and saves a checkpoint every 20 steps.</p>
<div class="verdict" id="verdict"><b id="vHead"></b><div class="nums" id="vNums"></div></div>
<p class="note">Honest note: so you can trigger it, the laptop here is a separate process on this same Sprite, running Daima's real laptop agent over HTTP. Pulling the plug kills its whole process group, job and heartbeats together. Handovers with a real remote machine as the laptop (a GitHub Actions runner) are recorded in the project's runs file.</p>
</div></section>

<section class="band" id="happened"><div class="wrap rise">
<h2>What just happened</h2>
<div class="log"><ol id="tl"><li><span>Start a job to see each step here.</span></li></ol></div>
</div></section>

<section class="band paper" id="numbers"><div class="wrap rise">
<h2>Every handover judges have triggered here</h2>
<div class="stats" id="stats"><div class="stat"><b>–</b><span>loading</span></div></div>
</div></section>

<section class="band"><div class="wrap rise">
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

<section class="band paper"><div class="wrap rise">
<h2>The real laptop's watch</h2>
<details><summary id="realSum">Timeline of the last real job this Sprite watched</summary><div class="log"><ol id="real"></ol></div></details>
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
