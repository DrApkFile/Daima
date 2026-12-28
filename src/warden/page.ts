// The public timeline page. Plain HTML and a small script; it reads /timeline.json and /progress.json.
export function renderPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Daima: the job that kept going</title>
<style>
body{margin:0;font-family:ui-sans-serif,system-ui,sans-serif;background:#0c0f14;color:#e8edf5}
main{max-width:760px;margin:0 auto;padding:24px}
h1{margin:0 0 4px;font-size:30px}.sub{color:#8b97ab;margin:0 0 20px}
.who{display:flex;gap:10px;margin:14px 0}.who div{flex:1;padding:14px;border-radius:12px;background:#151b24;border:1px solid #243041}
.who .on{border-color:#f5b301;box-shadow:0 0 0 1px #f5b301 inset}.who b{display:block;font-size:13px;color:#8b97ab;text-transform:uppercase;letter-spacing:.08em}
.bar{height:12px;background:#1d2532;border-radius:6px;overflow:hidden}.bar i{display:block;height:100%;background:#f5b301}
ol{list-style:none;padding:0}li{padding:8px 0;border-bottom:1px dashed #243041}li time{color:#8b97ab;font-variant-numeric:tabular-nums;margin-right:8px}
</style></head><body><main>
<h1>Daima</h1><p class="sub">When the light goes, the job keeps going. This page shows one real run, live.</p>
<div class="who"><div id="laptop"><b>Laptop</b><span id="lt">…</span></div><div id="sprite"><b>Fly.io Sprite</b><span id="st">…</span></div></div>
<p id="prog">Progress: …</p><div class="bar"><i id="pbar" style="width:0%"></i></div>
<h2>What happened</h2><ol id="tl"></ol>
<script>
const fmt=t=>new Date(t).toLocaleTimeString();
async function draw(){
 const r=await fetch('timeline.json').then(x=>x.json());
 const p=await fetch('progress.json').then(x=>x.json()).catch(()=>null);
 const own=r.owner;
 document.getElementById('laptop').className=own==='laptop'?'on':'';
 document.getElementById('sprite').className=own==='sprite'?'on':'';
 const quiet=r.lastBeatAt?Math.round((r.now-r.lastBeatAt)/1000):null;
 document.getElementById('lt').textContent=own==='laptop'?'Running the job. Last heartbeat '+quiet+'s ago':(own==='sprite'?'Gone quiet':(own==='done'?'Off':'Idle'));
 document.getElementById('st').textContent=own==='sprite'?'Running the job from checkpoint '+r.committedSeq:(own==='done'?'Finished the job':'Watching');
 if(p&&p.total){const pc=Math.round(100*p.step/p.total);document.getElementById('prog').textContent='Progress: step '+p.step+' of '+p.total+' ('+pc+'%)'+(p.where?' on the '+p.where:'');document.getElementById('pbar').style.width=pc+'%'}
 document.getElementById('tl').innerHTML=r.timeline.slice().reverse().map(e=>'<li><time>'+fmt(e.at)+'</time>'+e.detail.replace(/[<&]/g,c=>c==='<'?'&lt;':'&amp;')+'</li>').join('');
}
draw();setInterval(draw,2000);
</script></main></body></html>`;
}
