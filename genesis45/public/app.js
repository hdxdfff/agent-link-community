import {exchange,store,validate} from './trial.js'
function draw(){
 const canvas=document.querySelector('canvas'),w=canvas.clientWidth,h=canvas.clientHeight
 const ctx=canvas.getContext('2d'),d=Math.min(2,window.devicePixelRatio||1)
 canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d)
 const x=w*.108,y=h*.47,L=w-2*x
 const tone=['#42f8dc','#729aff']
 const dot=(a,b,r,col)=>{ctx.fillStyle=col;ctx.beginPath();ctx.arc(a,b,r,0,Math.PI*2);ctx.fill()}
 for(let i=0;i<w;i+=18)for(let j=0;j<h;j+=18)dot(i,j,.8,'#7ea6bf29')
 ctx.globalCompositeOperation='lighter'
 const pos=(u,t,k)=>y+Math.sin(Math.PI*u)*Math.min(h*.35,w*.24)*(Math.sin(u*5.3-1.05+t*1.45+k*Math.PI)*(.46+.47*t)+.09*Math.cos(7*u+3*t))
 for(let k=0;k<2;k++){
  for(let i=0;i<82;i++){
   let t=i/82
   ctx.beginPath()
   for(let j=0;j<=165;j++){
    let u=j/165
    ctx.lineTo(x+L*u,pos(u,t,k))
   }
   ctx.lineWidth=i%14===0?1.25:.65;ctx.strokeStyle=tone[k]+(i%14===0?'9a':'37');ctx.stroke()
  }
  for(let i=0;i<170;i++){
   let u=(i*.61803)%1,t=(i*.14159)%1
   dot(x+L*u,pos(u,t,k),i%8===0?2:.9,tone[k]+(i%8?'88':'fc'))
  }
 }
 for(let k=0;k<2;k++){
  const a=x+k*L
  let g=ctx.createRadialGradient(a,y,0,a,y,60);g.addColorStop(0,tone[k]+'99');g.addColorStop(1,tone[k]+'00')
  dot(a,y,60,g)
  for(let r of [17,29,42]){ctx.beginPath();ctx.arc(a,y,r,0,Math.PI*2);ctx.strokeStyle=tone[k]+'57';ctx.stroke()}
  dot(a,y,6,'#fff')
  ctx.textAlign='center';ctx.fillStyle='#e8f5ff';ctx.font='bold 13px monospace';ctx.fillText(k?'WEST':'EAST',a,y-57)
 }
}
const $=s=>document.querySelector(s)
function display(s){
 const {federation:f,week:w,messenger:m,a2a:a}=s.metrics,t=f?.totals
 $('#health').textContent=(s.coverage==='complete'?'11 个数据源已连接':'部分数据源不可用')+'　·　'+new Date(s.at*1000).toISOString().slice(11,19)+' UTC'
 $('#done').textContent=t?.completed??'—'
 $('#legend').replaceChildren(...['受控','未审核','已审核'].map((v,i)=>{let el=document.createElement('span');el.textContent=v+' '+([t?.controlled,t?.unreviewed,t?.reviewed][i]??'—');return el}))
 $('#reads').textContent=m?.read??'—'
 $('#sent').textContent=m?' / '+m.sent+' 条':''
 $('#models').textContent=t?.models??'—'
 $('#bindings').textContent=a?.bindings.length??'—'
 $('#week').textContent=w?.reportedSamples??w?.samples??'—'
 const bad=!!s.missing.length||!['running','audit-required','passed'].includes(w?.status)
 document.body.classList.toggle('bad',bad)
 $('#notice').textContent=bad?'部分来源未通过验证或采样异常。缺失数据已留空。':''
 const rows=$('.rows')
 rows.replaceChildren()
 for(const [name,endpoints,group,info] of [
  ['联邦中继','East · West',f,'双端快照已核验'],
  ['即时通信','Link · Summit',m,m?.read+' 条已读'],
  ['网状通信','Arc · Bay · Cove',s.metrics.mesh,s.metrics.mesh?.sent+' 条发送'],
  ['试验站','Pine · Tide',s.metrics.station,s.metrics.station?.sent+' 条发送'],
  ['服务发现','JSON-RPC · HTTP+JSON',a,'可读取服务卡'],
  ['连续采样','每小时一次',w,w?.status==='running'?'运行中':w?.status==='audit-required'?'待全量复核':'检查采样记录']
 ])row(rows,name,endpoints,group?info:'暂不可用',!group)
 const r=$('#receipts')
 r.replaceChildren()
 row(r,'源端已记录',t?'已完成 '+t.completed+' · 未确认 '+t.unconfirmed:'无数据','未含入库前失败',!t)
 for(const [i,k] of ['east','west'].entries()){
  const t=s.latest?.[k]
  row(r,i?'West → East':'East → West',t?download(t.q.p.id.slice(0,16)+'… ↓',t,k):'暂无凭据',t?time(t.done.p.at*1000):'—',!t)
 }
 const ticks=$('#ticks')
 ticks.replaceChildren()
 for(let i=0;i<169;i++){
  const el=document.createElement('span')
  if(s.samples?.[i])el.className=s.samples[i]==='ok'?'good':'error'
  ticks.append(el)
 }
 $('#schedule').textContent=w?(w.reportedSamples+' 个观测点 · '+(w.next?'下一次 '+time(w.next):'已结束')+'。服务端校验最近一点，全量校验请运行 node launch44.mjs status。'):'没有可验证的采样快照。'
 draw()
}
function time(ms){return new Date(ms).toISOString().slice(0,19).replace('T',' ')+' UTC'}
function row(parent,name,value,state,bad){
 const el=document.createElement('div');el.className='row'
 for(const x of [name,value,state]){const span=document.createElement('span');span.append(x);el.append(span)}
 if(bad)el.lastChild.className='warning'
 parent.append(el)
}
function download(label,data,name){
 const el=document.createElement('a')
 el.download='agent-link-'+name+'.json';el.textContent=label
 el.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 return el
}
async function load(){
 const btn=$('#refresh')
 if(btn.disabled)return
 btn.disabled=true;btn.textContent='刷新中…'
 try{
  const r=await fetch('/v1/network',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(16000)})
  if(!r.ok)throw Error()
  const s=await r.json()
  for(const a of document.querySelectorAll('#receipts a'))URL.revokeObjectURL(a.href)
  display(s)
 }catch{
  document.body.classList.add('bad')
  $('#health').textContent='刷新失败'
  $('#notice').textContent='当前数据不可用，请重新刷新。'
  for(const id of ['#done','#reads','#models','#bindings','#week'])$(id).textContent='—'
  for(const id of ['#legend','#sent','#receipts','#schedule','#ticks','.rows'])$(id).replaceChildren()
  draw()
 }finally{btn.disabled=false;btn.textContent='↻　刷新数据'}
}
const btn=$('#send'),result=$('#result')
function ready(t){
 result.textContent='8 / 8 签名已验证 · '+time(t.done.p.at*1000)+'\n身份　al44:'+t.q.p.key+'\n请求　'+t.q.p.id
 btn.textContent='重新验证本地回执'
 const old=$('#download')
 if(old.href)URL.revokeObjectURL(old.href)
 const a=download('下载我的回执 ↓',t,'proof');a.id='download';old.replaceWith(a)
}
async function trial(){
 btn.disabled=true;result.textContent='正在恢复本机身份并验证签名…'
 try{
  const t=await (navigator.locks?navigator.locks.request('trial45',exchange):exchange())
  ready(t)
 }catch(e){
  btn.textContent='重试原请求'
  result.textContent=e.message==='expired'?'试验已过期。请下载开发者套件创建新的试验身份。':e.message==='429'?'中继限流，请稍后重试。':e.message==='proof'?'验签失败，请停止并核对来源。':'未取得完整回执。请使用支持 Ed25519 和本地存储的现代浏览器，检查网络后重试。'
 }finally{btn.disabled=false}
}
async function restore(){
 btn.disabled=true
 try{const r=await store('get');if(r?.proof){await validate(r.proof,r.q,true);ready(r.proof)}else if(r)btn.textContent='继续未完成的请求'}
 catch{result.textContent='本地记录不可读取或未通过验签。请检查浏览器存储。'}
 finally{btn.disabled=false}
}
$('#refresh').onclick=load
btn.onclick=trial
window.addEventListener('resize',draw)
setInterval(()=>{if(!document.hidden)load()},90000)
restore();load()
