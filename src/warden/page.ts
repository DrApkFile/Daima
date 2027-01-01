// The public page: the judge's "Pull the plug" demo first, then the numbers, then the real laptop's
// timeline. Plain HTML and one small script (no template literals inside, so this file stays one string).
import { RECORDED as R } from "./recorded.js";

const s1 = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

export function renderPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Daima: pull the plug, the job keeps going</title>
<link rel="icon" href="data:,">
<meta name="description" content="When the power goes, your running job moves to a Fly.io Sprite and finishes with the same answer.">
<style>
:root{--bg:#0b0e13;--card:#131922;--line:#243041;--mute:#8b97ab;--ink:#eef2f8;--amber:#f5b301;--green:#3ddc84;--red:#ff5d5d}
*{box-sizing:border-box}body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink);line-height:1.45}
main{max-width:880px;margin:0 auto;padding:28px 20px 60px}
.kick{color:var(--amber);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:12px;margin:0}
h1{font-size:clamp(28px,5vw,44px);line-height:1.1;margin:6px 0 10px}
.lede{color:#c9d2e0;font-size:17px;max-width:680px;margin:0 0 22px}
.stage{display:grid;grid-template-columns:1fr auto 1fr;gap:12px;align-items:stretch}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;position:relative;transition:border-color .3s,box-shadow .3s,opacity .3s}
.card.on{border-color:var(--amber);box-shadow:0 0 0 1px var(--amber) inset,0 0 28px rgba(245,179,1,.15)}
.card.dead{opacity:.45}
.card h3{margin:0;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--mute)}
.card .big{font-size:30px;font-weight:800;font-variant-numeric:tabular-nums;margin:8px 0 2px}
.card .what{color:#c9d2e0;font-size:14px;min-height:40px}
.bar{height:10px;background:#1d2532;border-radius:6px;overflow:hidden;margin-top:10px}.bar i{display:block;height:100%;width:0;background:var(--amber);transition:width .4s}
.arrow{display:flex;align-items:center;justify-content:center;color:var(--mute);font-size:26px}
.controls{display:flex;gap:12px;flex-wrap:wrap;margin:18px 0 8px}
button{font:inherit;font-weight:700;border-radius:12px;border:0;padding:14px 22px;cursor:pointer;font-size:16px}
#go{background:var(--amber);color:#111}#plug{background:var(--red);color:#fff}
button:disabled{opacity:.35;cursor:not-allowed}
.say{min-height:24px;color:#c9d2e0;margin:6px 0 0}
.verdict{margin-top:14px;padding:16px;border-radius:14px;background:#0f2a1b;border:1px solid #1f6b43;display:none}
.verdict.bad{background:#2a1010;border-color:#6b1f1f}
.verdict b{font-size:20px}.verdict .nums{display:flex;gap:22px;flex-wrap:wrap;margin-top:8px;color:#c9d2e0;font-size:14px}
.verdict .nums span b{display:block;font-size:22px;color:var(--ink);font-variant-numeric:tabular-nums}
.note{color:var(--mute);font-size:13px;margin-top:10px}
h2{font-size:18px;margin:34px 0 10px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px}.stat b{display:block;font-size:24px;font-variant-numeric:tabular-nums}.stat span{color:var(--mute);font-size:13px}
ol{list-style:none;padding:0;margin:0}li{padding:7px 0;border-bottom:1px dashed var(--line);font-size:14px}li time{color:var(--mute);font-variant-numeric:tabular-nums;margin-right:10px}
details{margin-top:8px}summary{cursor:pointer;color:var(--mute)}
footer{margin-top:40px;color:var(--mute);font-size:13px}
@media (max-width:640px){.stage{grid-template-columns:1fr}.arrow{transform:rotate(90deg)}}
</style></head><body><main>
<p class="kick">Daima · Fly.io Hack-mas</p>
<h1>Pull the plug. Watch the job move.</h1>
<p class="lede">In Lagos the power goes without warning, and a laptop running a long job dies with it. Daima watches the job from a Fly.io Sprite; when the laptop goes quiet, the Sprite takes the job from its last checkpoint and finishes it with exactly the same answer, then puts the results in Box through the Sprites Box connector.</p>

<div class="stage">
 <div class="card" id="lap"><h3>Laptop</h3><div class="big" id="lapStep">–</div><div class="what" id="lapWhat">Waiting for you to start a job.</div><div class="bar"><i id="lapBar"></i></div></div>
 <div class="arrow">➜</div>
 <div class="card" id="spr"><h3>Fly.io Sprite</h3><div class="big" id="sprStep">–</div><div class="what" id="sprWhat">Watching for heartbeats.</div><div class="bar"><i id="sprBar"></i></div></div>
</div>
<div class="controls"><button id="go">Start a job</button><button id="plug" disabled>Pull the plug</button></div>
<p class="say" id="say">A real training job (logistic regression, 400 steps) runs on the laptop and saves a checkpoint every 20 steps.</p>
<div class="verdict" id="verdict"><b id="vHead"></b><div class="nums" id="vNums"></div></div>
<p class="note">Honest note: so you can trigger it, the laptop here is a separate process on this same Sprite, running Daima's real laptop agent over HTTP. Pulling the plug kills its whole process group, job and heartbeats together. Handovers with a real remote machine as the laptop (a GitHub Actions runner) are recorded in the project's runs file.</p>

<h2>Every handover judges have triggered here</h2>
<div class="stats" id="stats"><div class="stat"><b>–</b><span>loading</span></div></div>

<h2>Handovers with a real remote laptop (recorded)</h2>
<div class="stats">
 <div class="stat"><b>${R.identical} / ${R.runs}</b><span>same answer as uninterrupted</span></div>
 <div class="stat"><b>${s1(R.silenceMs.p50)}</b><span>last heartbeat to takeover, median (grace ${s1(R.takeoverAfterMs)})</span></div>
 <div class="stat"><b>${s1(R.silenceMs.p95)}</b><span>last heartbeat to takeover, slowest of ${R.runs}</span></div>
 <div class="stat"><b>${R.stepsRedoneMax ?? "–"}</b><span>most steps redone (of 1,200)</span></div>
 <div class="stat"><b>${R.spriteSecondsP50 === null ? "–" : R.spriteSecondsP50 + " s"}</b><span>Sprite time per handover, median</span></div>
</div>
<p class="note">A GitHub Actions runner played the laptop, talking to this Sprite over the internet with the production 45-second grace period; the power was cut at ${R.runs} different moments. Source: ${R.file} (${R.when.slice(0, 10)}, commit ${R.commit}).</p>

<h2>What just happened</h2>
<ol id="tl"><li>Start a job to see each step here.</li></ol>

<h2>The real laptop's watch</h2>
<details><summary id="realSum">Timeline of the last real job this Sprite watched</summary><ol id="real"></ol></details>

<footer>Daima ("always" in Swahili). The laptop agent, the warden and the lease that fences out a late laptop are the same code on this page and on a real machine. Nigeria's national grid collapsed 12 times in 2024 (ThisDay).</footer>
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
  $("lap").className="card"+(ph==="laptop"?" on":"")+(ph==="cut"||ph==="sprite"||(ph==="done"&&run.outcome==="handover")?" dead":"");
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
  $("tl").innerHTML=tl.length?tl.map(function(e){return "<li><time>"+fmt(e.at)+"</time>"+esc(e.detail)+"</li>"}).join(""):"<li>Start a job to see each step here.</li>";
 }).catch(function(){})}
function stats(){fetch("runs.json",{cache:"no-store"}).then(function(r){return r.json()}).then(function(x){
 $("stats").innerHTML=[[x.handovers,"handovers triggered here"],[x.handovers?x.identical+" / "+x.handovers:"–","same answer as uninterrupted"],[secs(x.takeoverDelayMs.p50),"plug to takeover, median"],[secs(x.takeoverDelayMs.p95),"plug to takeover, p95"],[secs(x.takeoverAfterMs),"grace period (demo setting)"]].map(function(a){return "<div class='stat'><b>"+esc(a[0])+"</b><span>"+esc(a[1])+"</span></div>"}).join("")}).catch(function(){})}
function real(){fetch("timeline.json",{cache:"no-store"}).then(function(r){return r.json()}).then(function(r){
 $("realSum").textContent="Timeline of the last real job this Sprite watched ("+r.owner+")";
 $("real").innerHTML=(r.timeline||[]).slice().reverse().map(function(e){return "<li><time>"+new Date(e.at).toLocaleString()+"</time>"+esc(e.detail)+"</li>"}).join("")||"<li>No real job yet.</li>"}).catch(function(){})}
draw();stats();real();
setInterval(function(){draw();if(last&&(last.phase==="done"||last.phase==="idle"))stats()},700);
setInterval(real,15000);
</script></main></body></html>`;
}
