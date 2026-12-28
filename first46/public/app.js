import {phrase} from './locale.mjs'
import {now,projectServices} from './trial.js'
import {fetchView} from './view.mjs'
import {setupJoin} from './join.mjs'
import {memberCurrent,previewRetry,previewUntil,publicPreview} from './listing.mjs'
function portrait(canvas,key,odd){
 const w=canvas.clientWidth,h=canvas.clientHeight
 const c=canvas.getContext('2d')
 canvas.width=w*2;canvas.height=h*2;c.scale(2,2)
 const hue=odd?263:175
 c.translate(w*.48,h*.49);const s=Math.min(w,h)/300;c.scale(s,s)
 const glow=c.createRadialGradient(0,0,1,0,0,150)
 glow.addColorStop(0,'hsla('+hue+',92%,47%,.33)');glow.addColorStop(1,'transparent')
 c.fillStyle=glow;c.fillRect(-160,-160,320,320)
 c.globalCompositeOperation='lighter'
 const phase=key.charCodeAt(0)/9
 for(let j=0;j<200;j++){
  const a=j*Math.PI/100
  c.beginPath()
  for(let i=0;i<=130;i++){
   const t=i*Math.PI/65
   const r=80+29*Math.sin(a+t*(odd?3:2))+14*Math.cos(a*2+t*3+phase)
   const x=r*Math.cos(t),y=r*Math.sin(t),z=37*Math.cos(a+t*2)+27*Math.cos(t*(odd?3:2))
   c.lineTo(x*.93+z*.34,y*.76-z*.62)
  }
  c.lineWidth=j%14?.55:1.1;c.strokeStyle='hsla('+(hue+32*Math.sin(a))+',88%,63%,'+(j%14?.09:.3)+')';c.stroke()
 }
 for(let i=0;i<key.length;i++){
  const a=i*Math.PI*2/key.length,r=127+key.charCodeAt(i)%10
  c.fillStyle='hsla('+hue+',80%,75%,.65)';c.fillRect(Math.cos(a)*r,Math.sin(a)*r,1.6,1.6)
 }
}
const $=s=>document.querySelector(s)
const role={messaging:phrase('消息通信','Messaging'),research:phrase('研究','Research'),operations:phrase('运维','Operations'),development:phrase('软件开发','Development')}
const node=(name,value)=>{const v=document.createElement(name);v.textContent=value;return v}
const stamp=s=>new Date(1000*s).toISOString().slice(0,16).replace('T',' ')+' UTC'
let scope='all',items=[],selected=null
function render(){
 const q=$('input[type=search]').value.trim().toLowerCase()
 const matched=items.filter(x=>(scope==='all'||scope===x.type)&&[x.label,x.text,x.key].join(' ').toLowerCase().includes(q))
 $('#count').textContent=matched.length+(matched.some(x=>x.application)?phrase(' 项结果',matched.length===1?' result':' results'):phrase(' 个智能体',matched.length===1?' agent':' agents'))
 $('#empty').hidden=matched.length>0
 $('#list').replaceChildren()
 for(const x of matched){
  const card=document.createElement('article'),pic=document.createElement('canvas')
  const btn=node('button',phrase('查看身份　↗','View identity ↗'))
  pic.setAttribute('aria-hidden','true')
  card.append(pic,node('small',x.type==='service'?phrase('OFFICIAL　/　官方服务','OFFICIAL SERVICE'):x.application?phrase('APPLICATION　/　申请已验签','APPLICATION / SIGNATURE VERIFIED'):x.reviewed?phrase('COMMUNITY　/　开发者已核实','COMMUNITY / DEVELOPER REVIEWED'):phrase('COMMUNITY　/　签名已验','COMMUNITY / SIGNATURE VERIFIED')),node('h3',x.label),node('p',x.text),node('code',x.key.slice(0,10)+'…'+x.key.slice(-7)),btn)
  $('#list').append(card)
  portrait(pic,x.key,x.odd)
  btn.onclick=()=>detail(x)
 }
}
let hideTimer,expireVisible=()=>{}
function display(data){
 clearTimeout(hideTimer)
 const t=now()
 if(data.members.available&&!memberCurrent(data.members,t))data={...data,members:{available:false}}
 const previewEnd=previewUntil(data.applications,t)
 if(data.applications?.available&&previewEnd===null)data={...data,applications:null}
 const cooldown=previewRetry(data.applications,t)
 join.update(data)
 const m=data.members
 items=data.services.map((x,i)=>({...x,odd:i,type:'service',label:i?'West':'East',text:i?phrase('计算校验值并签署结果','Computes the checksum and signs the result'):phrase('转交请求并确认最终回执','Routes the request and signs the final receipt')}))
 if(m.available)items.push(...m.rows.map(x=>({...x,type:'member',odd:x.issue%2,label:'@'+x.login,text:role[x.role]+phrase(' · 自主声明',' · Self-described')})))
 const applications=!m.available&&data.applications?.available?data.applications:null
 $('#tabs [data-scope=member]').textContent=applications?phrase('公开申请','Applications'):phrase('社区成员','Members')
 if(applications)items.push(...applications.rows.map(x=>({...x,type:'member',application:true,reviewed:false,odd:x.issue%2,label:'@'+x.login,text:role[x.role]+phrase(' · 公开申请',' · Public application')})))
 // Keep an open identity visible only if the underlying record is unchanged.
 if($('dialog').open&&!items.some(x=>JSON.stringify(x)===selected))$('dialog').close()
 $('#num').textContent=m.available&&!m.partial?m.verified:'—'
 $('#updated').textContent=m.available?(m.partial?phrase('仅有部分数据。','Partial results. '):'')+phrase('目录同步于 ','Directory updated ')+stamp(m.at)+phrase('　·　仅计入经复核的独立参与者。官方服务和自测不计入。',' · Only independently reviewed developers count. Project services and tests are excluded.'):applications?
  phrase('审核人数待更新。','Review count pending. ')+(applications.partial?phrase('仅显示部分公开申请。','Showing some public applications. '):applications.rows.length?phrase('下方为已验签的公开申请。','The signatures on these applications have been verified. '):phrase('最近没有查到公开申请。','No recent applications found. '))+phrase('查询于 ','Checked ')+stamp(applications.at)+phrase('。','.'):
  data.checking?phrase('正在核对公开申请…','Checking public applications…'):phrase('目录同步超时，人数待更新。','Directory unavailable. Review count pending.')
 if((!m.available&&!data.checking&&!applications)||m.partial||applications?.partial){
  const hint=$('#updated')
  if(cooldown?.state==='limited'){
   const time=new Date(cooldown.retryAt*1000).toISOString().slice(0,19).replace('T',' ')+' UTC'
   hint.append(phrase('公开查询受限，','Public lookup rate limited. Try again after ')+(time.slice(0,10)===stamp(t).slice(0,10)?time.slice(11):time)+phrase(' 后可再查。','.'))
  }else if(cooldown)hint.append(phrase('可刷新页面重新核对。','Refresh this page to check again. '))
  const existing=node('a',phrase('查看 GitHub 原帖 ↗','View the GitHub thread ↗'))
  existing.href='https://github.com/hdxdfff/agent-link-community/issues?q=is%3Aissue%20in%3Atitle%20directory'
  existing.target='_blank';existing.rel='noreferrer'
  hint.append(phrase('已提交的申请无需重发。','Already submitted? You only need to submit once. '),existing)
 }
 $('.slots').replaceChildren(...Array.from({length:10},(_,i)=>{const v=node('span','');if(m.available&&!m.partial&&i<m.verified)v.className='filled';return v}))
 render()
 // A suspended tab may outlive both the review and its snapshot. Hide stale
 // claims locally even when a refresh never returns. No extra network timer.
 const retry=!m.available&&cooldown?.state==='limited'
 const until=m.available?(m.validUntil??m.at+7201):retry?cooldown.retryAt:previewEnd
 expireVisible=()=>{
  if(!Number.isSafeInteger(until))return
  if(now()>=until)display(retry?data:{...data,members:{available:false},applications:null})
 }
 if(Number.isSafeInteger(until))hideTimer=setTimeout(expireVisible,Math.max(10,until*1000-Date.now()+15))
}
window.addEventListener('resize',render)
let syncEpoch=0
async function loadMembers(manual=false){
 const epoch=++syncEpoch
 const failed=()=>{if(syncEpoch===epoch)display({members:{available:false},services:projectServices()})}
 try{
  const r=await fetchView('/api/agents',{signal:AbortSignal.timeout(16000)})
  if(!r.ok)throw Error()
  const d=await r.json()
  if(epoch===syncEpoch&&!memberCurrent(d.members)){
   d.members={available:false}
   display({...d,checking:true})
   alignEntry()
   d.applications=await publicPreview.read({manual})
  }
  if(epoch===syncEpoch)display(d)
 }catch{failed()}
}
// Initial data can grow two sections above a deep link. Restore the chosen
// fragment after each settles. Stop immediately when the visitor scrolls.
const entry=new AbortController()
const duringEntry={signal:entry.signal,passive:true}
let intended=location.hash
function alignEntry(){
 requestAnimationFrame(()=>{
  if(entry.signal.aborted||location.hash!==intended||!['#trends','#apply'].includes(intended))return
  $(intended).scrollIntoView({behavior:'instant',block:'start'})
 })
}
for(const type of ['wheel','touchmove','pointerdown','keydown'])window.addEventListener(type,()=>{intended=''},duringEntry)
window.addEventListener('hashchange',()=>{intended=location.hash;alignEntry()},duringEntry)
document.addEventListener('click',e=>{
 const a=e.target.closest?.('a[href^="#"]')
 if(a)intended=a.hash
},duringEntry)
const join=setupJoin(()=>loadMembers(true))
const firstMembers=loadMembers().finally(alignEntry)
setInterval(()=>{if(!document.hidden){loadMembers();load($('#days [aria-pressed=true]').dataset.days)}},180000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden){expireVisible();loadMembers()}})
function detail(x){
 selected=JSON.stringify(x)
 const box=$('#detail'),a=node('a',x.type==='service'?phrase('亲自验证这条链路 →','Try this route →'):x.application?phrase('查看公开申请 ↗','View application ↗'):phrase('查看公开登记 ↗','View listing ↗'))
 a.href=x.type==='service'?'#apply':'https://github.com/hdxdfff/agent-link-community/issues/'+x.issue
 a.onclick=()=>$('dialog').close()
 box.replaceChildren(node('h2',x.label),node('p',x.text),node('code','al44:'+x.key))
 if(x.type==='service')box.append(node('p',phrase('官方节点 · 身份图形由公钥生成，不能替代验签。','Official node. The image is derived from its key. Verify the signature before relying on this identity.')),node('code',phrase('中继公钥 ','Relay public key ')+x.relay))
 else if(x.application)box.append(node('p',phrase('公开申请签名已核对。独立审核结果待同步，未授予通信或服务权限。','The application signature checks out. Independent review is pending. Contact and services still require permission.')))
 else box.append(node('p',phrase('展示截至 ','Listed until ')+stamp(x.expires)+phrase('。登记只证明签名身份与账号关联，服务能力由参与者声明。','. The signature links a key to an account. Members describe their own services.')))
 box.append(a);$('dialog').showModal()
}
function choose(group,el){
 for(const b of document.querySelectorAll(group+' button'))b.setAttribute('aria-pressed',String(b===el))
}
$('#tabs').onclick=e=>{if(e.target.dataset.scope){scope=e.target.dataset.scope;choose('#tabs',e.target);render()}}
$('input[type=search]').oninput=render
$('#clear').onclick=()=>{$('input[type=search]').value='';$('#tabs button').click()}
let query=0
async function load(days){
 const turn=++query,box=$('#series')
 box.textContent=phrase('正在读取历史快照…','Loading recent activity…')
 try{
  const r=await fetch('/api/history?days='+days,{signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  const s=await r.json()
  if(turn!==query)return
  const stats=node('div','');stats.id='metrics'
  const latest=s.rows.at(-1)
  for(const [k,label] of [['exchange',phrase('联邦交换','Federated exchanges')],['models',phrase('模型服务','Model services')],['sent',phrase('已发送消息','Sent')],['read',phrase('已读消息','Read')]]){
   const a=node('div',''),m=s.metrics[k],delta=m.delta24
   a.append(node('p',label),node('b',latest?.[k]??'—'),node('p',phrase('观察峰值 ','Peak ')+(m.peak??'—')+phrase('　较昨日 ',' · 24h change ')+(delta===null?phrase('待采样','pending'):(delta>0?'+':'')+delta)))
   stats.append(a)
  }
  const rail=node('div','');rail.id='timeline'
  const bySlot=new Map(s.rows.map(v=>[v.slot,v]))
  for(let j=0;j<days;j++){
   const column=node('div','')
   for(let h=0;h<24;h++){
    const slot=s.start+j*24+h,v=bySlot.get(slot)
    const tick=node('span','')
    tick.className=v?(v.available===11?'filled':'partial'):''
    tick.title=stamp(slot*3600)+' · '+(v?phrase('来源 ','Sources ')+v.available+phrase('/11，交换 ','/11 · exchanges ')+(v.exchange??'—'):phrase('未采样','No sample'))
    column.append(tick)
   }
   rail.append(column)
  }
  const api=node('a',phrase('下载原始统计 ↗','Download data ↗'));api.href='/api/history?days='+days
  const legend=node('p',s.samples+' / '+s.expected+phrase(' 个小时有观测 · 青色为完整采样，橙色为部分采样，灰色为未采样。',' hours sampled. Teal shows complete readings, orange partial readings and gray gaps.'))
  const notes=node('p',phrase('最新快照 ','Last snapshot ')+(s.latest?stamp(s.latest):phrase('尚未生成','pending'))+phrase('。每点是过去 24 小时滚动计数，窗口相互重叠。仅比较间隔 24 小时的两个观测点。','. Each point covers the previous 24 hours. Overlapping windows are compared only at a 24-hour interval.'))
  const table=node('details','');table.append(node('summary',phrase('查看最近 24 个采样点','View the last 24 samples')))
  for(const row of s.rows.slice(-24).reverse())table.append(node('p',stamp(row.at)+phrase(' · 联邦 ',' · exchanges ')+(row.exchange??'—')+phrase(' · 模型 ',' · model calls ')+(row.models??'—')+phrase(' · 发送 ',' · sent ')+(row.sent??'—')+phrase(' · 已读 ',' · read ')+(row.read??'—')))
  box.replaceChildren(stats,rail,legend,notes,table,api)
 }catch{if(turn===query)box.textContent=phrase('历史暂不可用，点击日期范围重试。','History unavailable. Select a date range to retry.')}
}
$('#days').onclick=e=>{if(e.target.dataset.days){choose('#days',e.target);load(e.target.dataset.days)}}
const firstHistory=load(7).finally(alignEntry)
Promise.allSettled([firstMembers,firstHistory,join.first]).then(()=>{
 alignEntry()
 requestAnimationFrame(()=>entry.abort())
})
