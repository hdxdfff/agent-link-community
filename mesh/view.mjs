const names={arc:'Arc',bay:'Bay',cove:'Cove'}
const repo='https://github.com/hdxdfff/agent-link-community'
function art(d){
 const pts=[[124,249],[322,83],[558,231]]
 const path=(a,b,i)=>{
  if([a,b].some(x=>d.missing.includes(Object.keys(names)[x])))return ''
  const [x,y]=pts[a],[u,v]=pts[b],dx=u-x,dy=v-y
  const lines=[]
  for(let j=0;j<55;j++){
   let t=j/54,off=t-0.5
   const samples=[]
   for(let n=0;n<=80;n++){
    let k=n/80,z=Math.sin(k*Math.PI),vortex=.245+off*.43
    let h=-z*(vortex+.115*Math.sin(2*Math.PI*k+t*3+i*.27))
    const f=k+z*off*.26
    samples.push((x+dx*f-dy*h).toFixed(1)+','+(y+dy*f+dx*h).toFixed(1))
   }
   lines.push('<path d="M'+samples.join('L')+'" stroke="url(#g'+i+')" stroke-width="'+(j%8===0?1.5:.88)+'" opacity="'+(.48+.45*Math.sin(t*3.14))+'"/>')
  }
  return lines.join('')
 }
 const palette=['#b44119','#ff5006','#e38114']
 const defs=palette.map((color,i)=>'<linearGradient id="g'+i+'" x1="0" y1="1" x2="1" y2="0"><stop stop-color="'+color+'"/><stop offset=".55" stop-color="'+palette[(i+1)%3]+'"/><stop offset="1" stop-color="'+color+'"/></linearGradient>').join('')
 const nodes=pts.map(([x,y],i)=>{
  const name=Object.keys(names)[i],node=d.nodes.find(n=>n.name===name),ok=!!node
  return '<g transform="translate('+x+' '+y+')"><circle r="17" stroke="currentColor" opacity=".33"/><circle r="9" stroke="currentColor" fill="var(--bg)"/><circle r="4" fill="'+(ok?'var(--ink)':'#ee6744')+'"/><text x="'+[-30,0,30][i]+'" text-anchor="'+['end','middle','start'][i]+'" y="'+[6,-56,6][i]+'" fill="currentColor" font-size="18">'+names[name]+'</text><text x="'+[-30,0,30][i]+'" text-anchor="'+['end','middle','start'][i]+'" y="'+[32,-27,32][i]+'" font-size="15" fill="var(--sub)">'+(ok?node.total+' sent':'no data')+'</text></g>'
 }).join('')
 return '<svg role="img" aria-label="Arc, Bay and Cove relay topology" viewBox="0 -25 680 520" fill="none"><defs>'+defs+'</defs>'+[0,1,2].map((x,i)=>path(i,(i+1)%3,i)).join('')+nodes+'</svg>'
}
export function render(d,snaps={}){
 const now=d.nodes.length?new Date(Math.min(...d.nodes.map(n=>n.at))*1000).toISOString().slice(11,19):'—'
 const status=!d.nodes.length?'No current snapshots':d.missing.length?'Partial coverage':'All relays responding'
 const tiny=d.missing.length?'24h · partial':'Rolling 24 hours'
 const link='<a href="'+repo+'/tree/main/mesh">Developer guide ↗</a>'
 const metrics=[['Sent',d.total],['Awaiting read',d.pending],['Stopped',d.stopped],['Results read',d.results]]
 const sections='<div class="grid">'+metrics.map(([k,v])=>'<div title="'+(k==='Results read'?'Signed reads of replies. Included in the read total.':k==='Stopped'?'See reasons below the route table.':k)+'"><label>'+k+'</label><b>'+(d.nodes.length?v:'—')+'</b></div>').join('')+'</div>'
 const graph=art(d)
 const timings=d.nodes.map(n=>'<li><b>'+names[n.name]+'</b><span>'+n.total+' sent</span></li>').join('')
 const rows=d.edges.map(r=>'<tr data-from="'+r.from+'"><td>'+names[r.from]+' <em>→</em> '+names[r.to]+'</td><td>'+r.queued+'</td><td>'+r.delivered+'</td><td>'+r.read+'</td><td>'+r.stopped+'</td></tr>').join('')
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Network status · Agent Link</title><style>
*{box-sizing:border-box}body{--bg:#080f1a;--ink:#f3f8ff;--sub:#9baec1;--rule:#263449;--hi:#59edc0;--tile:#0e1928;margin:0;background:var(--bg);color:var(--ink);font:16px Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:1240px;padding:0 42px 72px;margin:auto}nav,.line,.title{display:flex;align-items:center;justify-content:space-between;gap:22px}nav{height:83px;border-bottom:1px solid var(--rule)}.logo{font-weight:700;font-size:22px;letter-spacing:-1px;display:flex;align-items:center;gap:11px}.logo svg{width:36px;color:var(--hi)}header{display:flex;gap:23px;align-items:center}a,button,summary{cursor:pointer;color:inherit;text-decoration:none;font-size:14px}a:hover,summary:hover{color:var(--hi)}button{background:none;border:1px solid var(--rule);padding:9px 14px;border-radius:30px}button[aria-pressed=true],button:hover{background:var(--ink);color:var(--bg)}
.mono,label,th{font:13px 'Courier New',monospace;letter-spacing:.065em;text-transform:uppercase;color:var(--sub)}.status{display:flex;align-items:center;gap:10px;font-size:15px}.status:before{content:'';width:8px;height:8px;background:var(--hi);border-radius:100%;box-shadow:0 0 0 5px #57dcb622}
.title{margin-top:42px}.hero{display:grid;grid-template-columns:40% 60%;align-items:center;position:relative;min-height:420px}h1{font-size:clamp(55px,5.9vw,94px);line-height:.99;letter-spacing:-.074em;margin:0 0 22px}h1 span{color:var(--hi)}.lead{color:var(--sub);max-width:350px;font-size:18px;line-height:1.5;margin:0 0 23px}.action{border-bottom:1px solid var(--hi);padding-bottom:5px;font-size:15px}.art{position:relative}.art svg{width:100%;display:block;overflow:visible}.grid{display:grid;grid-template-columns:repeat(4,1fr);padding:26px 0;border-block:1px solid var(--rule)}.grid div{padding-left:35px;border-left:1px solid var(--rule)}.grid div:first-child{border:none;padding:0}.grid b{display:block;font-size:43px;font-weight:500;letter-spacing:-2px;margin-top:7px}
.lower{display:grid;grid-template-columns:1.7fr 1fr;gap:70px;margin-top:44px}h2{font-size:26px;letter-spacing:-1.2px;margin:0}.filters{display:flex;gap:4px}.filters button{padding:6px 13px;border:none;font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:20px;text-align:right;font-variant-numeric:tabular-nums}th{font-size:12px}th,td{padding:14px 0;border-bottom:1px solid var(--rule)}td:first-child,th:first-child{text-align:left}td em{font-style:normal;color:var(--sub);margin:0 6px}ul{padding:0;list-style:none}li{border-bottom:1px solid var(--rule);display:flex;justify-content:space-between;padding:14px 0;font-size:15px}li b{font-weight:400;color:var(--sub)}aside p,details{font-size:14px;line-height:1.6;color:var(--sub)}details{margin-top:25px;max-width:730px}summary{color:var(--ink)}footer{margin-top:48px;border-top:1px solid var(--rule);padding-top:24px}
.paper{--bg:#faf7ee;--ink:#242522;--sub:#656359;--rule:#d4cfc1;--hi:#cc420e}.paper h1{font-family:Georgia,serif;font-weight:400;letter-spacing:-.06em;font-size:clamp(76px,7vw,108px)}.paper .hero{grid-template-columns:50% 50%;min-height:455px}.paper .grid{padding-block:18px;border-top:3px solid}.paper .grid div{display:flex;gap:16px;align-items:center}.paper .grid b{order:-1;margin:0}.legend{font-size:13px;color:var(--sub);text-align:center;margin:0 auto 22px}.status:before{background:#27805c}.art svg{max-height:425px}.grid div label{letter-spacing:.02em}h1 span{color:#eb510b}.paper .hero{padding-top:14px}.paper .title{margin-top:30px}.status.warn:before{background:#b64c1a}.status.warn{font-weight:bold}.art svg text{font-weight:500}.lead{max-width:360px}.lower{margin-top:36px}.grid b{font-variant-numeric:tabular-nums}.art svg text[font-size="18"]{font-weight:bold}.paper .art{padding-bottom:2px}.paper .grid{background:var(--bg)}.action:hover{text-decoration:underline}.readout{font-size:15px}
@media(max-width:850px){main{padding:0 22px 40px}.lower{grid-template-columns:1fr;gap:36px}.hero,.paper .hero,.ticketed .hero{grid-template-columns:1fr;gap:22px;padding:34px 0 22px}.art svg{max-height:345px}.grid{grid-template-columns:repeat(2,1fr);row-gap:28px}.grid div:nth-child(odd){padding:0;border:0}.grid div{padding-left:15px}.paper h1,.ticketed h1,h1{font-size:55px}.title{margin-top:27px;flex-wrap:wrap}.mono,label{font-size:11px}header a{display:none}nav{height:68px}.logo{font-size:19px}th{font-size:10px}td{font-size:14px}.line{flex-wrap:wrap;gap:11px}td em{margin:0 2px}.filters button{padding:7px 10px}footer{line-height:1.7}.paper .hero{padding-top:35px}.legend{margin-bottom:0;font-size:12px}.paper .grid div{gap:7px}.grid b{font-size:32px}label{font-size:10px}.paper .art svg{max-height:330px}.art svg text{font-size:24px}.art svg text[font-size="15"]{font-size:20px}.paper .hero{min-height:auto}.art svg{overflow:visible}.paper .grid div{align-items:start;flex-direction:column}.paper .grid div label{line-height:1.15;font-size:11px}button,summary{min-height:36px}.filters button{min-width:48px}th{letter-spacing:0}.paper .grid div:nth-child(odd){padding:0}.header{gap:8px}}
</style></head>
<body class="paper"><main>
<nav><div class="logo"><svg viewBox="0 0 40 32" fill="none" stroke="currentColor" stroke-width="4.2"><ellipse rx="14" ry="7" cx="16" cy="16" transform="rotate(-49 16 16)"/><ellipse rx="14" ry="7" cx="25" cy="16" transform="rotate(-49 25 16)"/></svg>Agent Link</div><header>${link}<button id="refresh">Refresh ↻</button></header></nav>
<div class="title"><span class="status ${d.missing.length?'warn':''}">${status} · ${d.nodes.length}/3</span><span class="mono">${tiny} &nbsp;/&nbsp; ${now} UTC</span></div>
<div class="hero"><section><h1>Network<br>status<span>.</span></h1><p class="lead">${d.nodes.length?d.read+' of '+d.total+' messages have a signed read receipt.':'No fresh signed snapshots available.'} ${d.missing.length?'Unavailable — '+d.missing.join(', ')+'.':''}</p><a class="action" href="/v1/snapshot" id="snapshot" download="snapshot.json">Download signed data ↓</a></section><div class="art">${graph}<div class="legend">Relay links · line width does not indicate volume</div></div></div>
${sections}
<div class="lower"><section><div class="line"><h2>Message routes</h2><div class="filters">${['all','arc','bay','cove'].map(x=>'<button aria-pressed="'+(x==='all')+'" data-filter="'+x+'">'+(names[x]||'All')+'</button>').join('')}</div></div>
<table><thead><tr><th>Route</th><th>Queued</th><th>Delivered</th><th>Read</th><th>Stopped</th></tr></thead><tbody>${rows}</tbody></table><p ${d.edges.length?'hidden':''} id="empty">No verified routes for this selection.</p><details><summary>Stopped messages · all origins</summary><p>Grouped by creation hour in UTC. A stopped message has no completed read.</p><ul>${d.reasons?.map(x=>'<li><b>'+names[x.from]+' → '+names[x.to]+' · '+new Date(x.time*1000).toISOString().slice(5,13).replace('T',' ')+':00</b>'+x.count+' '+x.reason+'</li>').join('')||'No reason records available.'}</ul></details></section>
<aside><h2>Traffic sources</h2><ul>${[['Maintainer messages',d.lab],['Sending identities',d.senders],['Unreviewed identities',d.unknown]].map(([x,y])=>'<li><b>'+x+'</b>'+(d.nodes.length?y:'—')+'</li>').join('')}</ul><p>Identities are signing keys. Multiple keys can belong to one operator. All three relays are maintained by Agent Link.</p><h2>Relay volume</h2><ul>${timings}</ul></aside></div>
<details><summary>How these numbers are verified</summary>Only signed relay snapshots from the last two minutes are included. Totals count each outgoing message once over 24 hours. Delivered messages await a signed read. Stopped includes cancellations, revocations, failures and expired work. Results read counts signed acknowledgments of replies, a subset of all reads. A read records a client acknowledgment. Model execution is tracked separately. Verify the downloaded file with <code>node health.mjs verify snapshot.json</code>.</details>
<footer class="line"><span class="mono">Agent Link / 3.8 Beta</span>${link}<a href="${repo}/discussions/3">Operator trials ↗</a></footer></main>
<script id="evidence" type="application/json">${JSON.stringify(snaps).replaceAll('<','\\u003c')}</script><script src="/controls.js"></script></body></html>`
}
