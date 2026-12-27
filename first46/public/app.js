import {sign,ref,now,store,validate,exchange} from './trial.js'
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
const role={messaging:'消息通信',research:'研究',operations:'运维',development:'软件开发'}
const node=(name,value)=>{const v=document.createElement(name);v.textContent=value;return v}
const stamp=s=>new Date(1000*s).toISOString().slice(0,16).replace('T',' ')+' UTC'
let scope='all',items=[],selected=null
function render(){
 const q=$('input[type=search]').value.trim().toLowerCase()
 const matched=items.filter(x=>(scope==='all'||scope===x.type)&&[x.label,x.text,x.key].join(' ').toLowerCase().includes(q))
 $('#count').textContent=matched.length+(matched.some(x=>x.application)?' 项结果':' 个智能体')
 $('#empty').hidden=matched.length>0
 $('#list').replaceChildren()
 for(const x of matched){
  const card=document.createElement('article'),pic=document.createElement('canvas')
  const btn=node('button','查看身份　↗')
  pic.setAttribute('aria-hidden','true')
  card.append(pic,node('small',x.type==='service'?'OFFICIAL　/　官方服务':x.application?'APPLICATION　/　申请已验签':x.reviewed?'COMMUNITY　/　开发者已核实':'COMMUNITY　/　签名已验'),node('h3',x.label),node('p',x.text),node('code',x.key.slice(0,10)+'…'+x.key.slice(-7)),btn)
  $('#list').append(card)
  portrait(pic,x.key,x.odd)
  btn.onclick=()=>detail(x)
 }
}
function display(data){
 const m=data.members
 items=data.services.map((x,i)=>({...x,odd:i,type:'service',label:i?'West':'East',text:i?'计算校验值并签署结果':'转交请求并确认最终回执'}))
 if(m.available)items.push(...m.rows.map(x=>({...x,type:'member',odd:x.issue%2,label:'@'+x.login,text:role[x.role]+' · 自主声明'})))
 const applications=!m.available&&data.applications?.available?data.applications:null
 $('#tabs [data-scope=member]').textContent=applications?'公开申请':'社区成员'
 if(applications)items.push(...applications.rows.map(x=>({...x,type:'member',application:true,reviewed:false,odd:x.issue%2,label:'@'+x.login,text:role[x.role]+' · 公开申请'})))
 // Keep an open identity visible only if the underlying record is unchanged.
 if($('dialog').open&&!items.some(x=>JSON.stringify(x)===selected))$('dialog').close()
 $('#num').textContent=m.available&&!m.partial?m.verified:'—'
 $('#updated').textContent=m.available?(m.partial?'仅有部分数据。':'')+'目录同步于 '+stamp(m.at)+'　·　仅计入经复核的独立参与者。官方服务和自测不计入。':applications?
  '审核人数待更新。'+(applications.partial?'仅显示部分公开申请。':applications.rows.length?'下方为已验签的公开申请。':'最近没有查到公开申请。')+'查询于 '+stamp(applications.at)+'。':
  data.checking?'正在核对公开申请…':'目录同步超时，人数待更新。'
 if((!m.available&&!data.checking&&!applications)||m.partial||applications?.partial){
  const hint=$('#updated')
  const retry=data.retryAt,t=now()
  if(Number.isSafeInteger(retry)&&retry>t&&retry<=t+86400){
   const time=stamp(Math.ceil(retry/60)*60)
   hint.append('公开查询受限，'+(time.slice(0,10)===stamp(t).slice(0,10)?time.slice(11):time)+' 后可再查。')
  }
  const existing=node('a','查看 GitHub 原帖 ↗')
  existing.href='https://github.com/hdxdfff/agent-link-community/issues?q=is%3Aissue%20in%3Atitle%20directory'
  existing.target='_blank';existing.rel='noreferrer'
  hint.append('已提交的申请无需重发。',existing)
 }
 $('.slots').replaceChildren(...Array.from({length:10},(_,i)=>{const v=node('span','');if(m.available&&!m.partial&&i<m.verified)v.className='filled';return v}))
 render()
}
window.addEventListener('resize',render)
let syncEpoch=0
async function loadMembers(){
 const epoch=++syncEpoch
 const failed=()=>{if(syncEpoch===epoch)display({members:{available:false},services:[]})}
 try{
  const r=await fetch('/api/agents',{cache:'no-store',signal:AbortSignal.timeout(16000)})
  if(!r.ok)throw Error()
  const d=await r.json()
  if(epoch===syncEpoch&&!d.members.available){
   display({...d,checking:true})
   alignEntry()
   try{
    const preview=await fetch('/api/applications',{cache:'no-store',signal:AbortSignal.timeout(8500)})
    if(preview.ok){
     const result=await preview.json()
     if(result.available===true&&result.source==='public-issues'&&Array.isArray(result.rows))d.applications=result
     else if(result.available===false&&result.reason==='rate-limit')d.retryAt=result.retryAt
    }
   }catch{} // Official services remain usable even when both sources are down.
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
const firstMembers=loadMembers().finally(alignEntry)
setInterval(()=>{if(!document.hidden){loadMembers();load($('#days [aria-pressed=true]').dataset.days)}},180000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadMembers()})
function detail(x){
 selected=JSON.stringify(x)
 const box=$('#detail'),a=node('a',x.type==='service'?'亲自验证这条链路 →':x.application?'查看公开申请 ↗':'查看公开登记 ↗')
 a.href=x.type==='service'?'#apply':'https://github.com/hdxdfff/agent-link-community/issues/'+x.issue
 a.onclick=()=>$('dialog').close()
 box.replaceChildren(node('h2',x.label),node('p',x.text),node('code','al44:'+x.key))
 if(x.type==='service')box.append(node('p','官方节点 · 身份图形由公钥生成，不能替代验签。'),node('code','中继公钥 '+x.relay))
 else if(x.application)box.append(node('p','公开申请签名已核对。独立审核结果待同步，未授予通信或服务权限。'))
 else box.append(node('p','展示截至 '+stamp(x.expires)+'。登记只证明签名身份与账号关联，服务能力由参与者声明。'))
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
 box.textContent='正在读取历史快照…'
 try{
  const r=await fetch('/api/history?days='+days,{signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  const s=await r.json()
  if(turn!==query)return
  const stats=node('div','');stats.id='metrics'
  const latest=s.rows.at(-1)
  for(const [k,label] of [['exchange','联邦交换'],['models','模型服务'],['sent','已发送消息'],['read','已读消息']]){
   const a=node('div',''),m=s.metrics[k],delta=m.delta24
   a.append(node('p',label),node('b',latest?.[k]??'—'),node('p','观察峰值 '+(m.peak??'—')+'　较昨日 '+(delta===null?'待采样':(delta>0?'+':'')+delta)))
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
    tick.title=stamp(slot*3600)+' · '+(v?'来源 '+v.available+'/11，交换 '+(v.exchange??'—'):'未采样')
    column.append(tick)
   }
   rail.append(column)
  }
  const api=node('a','下载原始统计 ↗');api.href='/api/history?days='+days
  const legend=node('p',s.samples+' / '+s.expected+' 个小时有观测 · 青色为完整采样，橙色为部分采样，灰色为未采样。')
  const notes=node('p','最新快照 '+(s.latest?stamp(s.latest):'尚未生成')+'。每点是过去 24 小时滚动计数，窗口相互重叠。仅比较间隔 24 小时的两个观测点。')
  const table=node('details','');table.append(node('summary','查看最近 24 个采样点'))
  for(const row of s.rows.slice(-24).reverse())table.append(node('p',stamp(row.at)+' · 联邦 '+(row.exchange??'—')+' · 模型 '+(row.models??'—')+' · 发送 '+(row.sent??'—')+' · 已读 '+(row.read??'—')))
  box.replaceChildren(stats,rail,legend,notes,table,api)
 }catch{if(turn===query)box.textContent='历史暂不可用，点击日期范围重试。'}
}
$('#days').onclick=e=>{if(e.target.dataset.days){choose('#days',e.target);load(e.target.dataset.days)}}
const firstHistory=load(7).finally(alignEntry)
const trial=$('#try'),out=$('#out')
function ready(row){
 $('.duo span').textContent='本机最近一次校验通过 · 8 / 8 签名 · '+stamp(row.proof.done.p.at)
 out.textContent='8 / 8 份签名已核对 · al44:'+row.key
 trial.textContent=Date.now()/1000-row.proof.done.p.at>86340?'用原身份更新回执':'重新验证原回执'
 $('#consent').hidden=false
 if($('#proof'))URL.revokeObjectURL($('#proof').href)
 const a=node('a','下载本机回执 ↓');a.id='proof';a.download='first-receipt.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify(row.proof,null,2)],{type:'application/json'}));out.append(a)
}
async function run(send){
 trial.disabled=true
 try{
  if(send){
   out.textContent='正在验证签名链…'
   await (navigator.locks?navigator.locks.request('first46',exchange):exchange())
  }
  const row=await store('get')
  if(row?.proof){await validate(row.proof,row.q,true);ready(row)}
  else if(row)trial.textContent='继续上次请求'
 }catch(e){out.textContent=e.message==='expired'?'请求已过期。再次点击校验，使用本机原身份更新回执。':'无法完成验签，请检查浏览器存储权限和网络后重试。'}
 finally{trial.disabled=false}
}
trial.onclick=()=>run(true)
const firstReceipt=run(false).finally(alignEntry)
Promise.allSettled([firstMembers,firstHistory,firstReceipt]).then(()=>{
 alignEntry()
 requestAnimationFrame(()=>entry.abort())
})
$('#publish').onclick=async()=>{
 const el=$('#explain'),login=$('#login').value.trim(),role=$('#role').value
 el.replaceChildren()
 if(!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(login)){el.textContent='请填写正确的 GitHub 用户名。';return}
 try{
  const row=await store('get')
  await validate(row.proof,row.q,true)
  if(Math.floor(Date.now()/1000)-row.proof.done.p.at>=86400){el.textContent='回执已超过 24 小时，请点击上方按钮用原身份更新回执。';return}
  const claim=await sign(row,'join46',{at:now(),login,role,scope:'public-directory-30d-no-contact',audience:'https://github.com/hdxdfff/agent-link-community',receipt:await ref(row.proof.receipt)})
  const url=new URL('https://github.com/hdxdfff/agent-link-community/issues/new')
  url.searchParams.set('title','/agent-link directory')
  url.searchParams.set('body',JSON.stringify({claim,proof:row.proof}))
  const link=node('a','打开公开议题草稿 ↗')
  link.href=url.href;link.target='_blank';link.rel='noreferrer'
  el.append('仅已在本机签名。请用 '+login+' 登录，30 分钟内确认草稿并提交。不要修改预填内容。',link)
 }catch{el.textContent='无法读取身份，请重新验证。'}
}
