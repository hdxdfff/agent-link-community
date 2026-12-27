import {encodeReport,kind,fields,statusOf} from './activation.mjs'
import {draw} from './plot.js'
import {services,compute} from './tools.mjs'
import {issuer} from './issuer.mjs'
import {exchange,store,ref,sign,now,check,id,enc,hash} from './trial.js'
const $=id=>document.getElementById(id)
const buttons=Array.from(document.querySelectorAll('.svc'))
const data=$('data'),go=$('go'),status=$('status'),answer=$('answer'),download=$('download')
let active=-1
const drafts=services.map(x=>x.sample)
function clear(){
 if(download.hasAttribute('href'))URL.revokeObjectURL(download.href)
 download.removeAttribute('href');download.hidden=true
 status.textContent='等待请求';answer.textContent='结果将在这里显示。'
}
function choose(i){
 if(active>=0)drafts[active]=data.value
 active=i;data.value=drafts[i]
 $('name').textContent=services[i].name
 $('desc').textContent=services[i].description
 buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
 clear()
}
buttons.forEach((b,i)=>{b.title='服务图标，固定示意';draw(b.querySelector('canvas'),i);b.onclick=()=>choose(i)})
choose(Math.max(0,services.findIndex(s=>s.id===new URLSearchParams(location.search).get("tool"))))
data.onfocus=()=>{if(status.textContent==='等待请求')answer.textContent='成功后可核对签发方公钥和请求摘要。'}
data.oninput=()=>{clear();data.onfocus()}
$('sample').onclick=()=>{data.value=services[active].sample;clear()}
async function attempt(){
 const proof=await exchange(),k=await store('get'),text=data.value,service=services[active].id
 const call=await sign(k,'call47',{id:id(),body:await hash(enc.encode(text)),service,to:issuer,receipt:await ref(proof.receipt),at:now()})
 const input={call,proof,text}
 const r=await fetch('/api/run',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(20000)})
 if(!r.ok)throw Error('HTTP '+r.status)
 const response=await r.json(),v=await check(response.answer,issuer,'answer47','at request result')
 if(v.request!==await ref(call)||v.result!==await hash(enc.encode(response.output))||Math.abs(v.at-call.p.at)>120||response.output!==compute(service,text))throw Error('proof')
 return {input,response}
}
go.onclick=async()=>{
 clear()
 const lock=state=>[...buttons,$('sample'),go,data].forEach(x=>x.disabled=state)
 try{
  compute(services[active].id,data.value)
 }catch{status.textContent='请检查输入';answer.textContent='请按照服务说明填写有效数据，最多 2048 字节。';return}
 lock(true);status.textContent='正在签名并发送…';answer.textContent='正在核对通信身份与服务结果。'
 try{
  const receipt=await (navigator.locks?navigator.locks.request('first46',attempt):attempt())
  status.textContent='签名有效 · 本机复算一致'
  const out=receipt.response.output
  if(active===0){
   const v=JSON.parse(out)
   answer.textContent=v.samples+' 个样本\n中位数 '+v.medianMs+' ms　P95 '+v.p95Ms+' ms\n峰值 '+v.maxMs+' ms'
  }else answer.textContent=active===2?JSON.parse(out).map(([s,n])=>n+' × '+s).join('\n'):out
  answer.textContent+='\n签发方 '+issuer.slice(0,12)+'…\n请求摘要 '+receipt.response.answer.p.request.slice(0,16)+'…'
  download.href=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}))
  download.download='receipt47.json';download.hidden=false
  if(matchMedia('(max-width:740px)').matches)status.scrollIntoView({block:'center'})
  refresh()
 }catch(e){
  status.textContent='未能验证结果'
  answer.textContent=e.message.includes('429')?'请求过多，请稍后重试。':'请检查网络、系统时间与本机存储权限后重试。'
 }finally{lock(false)}
}
let serial=0,timer,deadline=0
function clearStats(message){
 $('stats').replaceChildren()
 $('breakdown').textContent=message
 $('views').textContent=''
}
function expireStats(){
 if(deadline&&deadline<=now()){
  deadline=0
  clearStats('统计已过期。点击“重新验签”获取最新数据。')
 }
}
document.addEventListener('visibilitychange',expireStats)
window.addEventListener('pageshow',expireStats)
async function refresh(){
 const seq=++serial,retry=$('verifyStats')
 if(retry){retry.disabled=true;retry.textContent='核验中…'}
 try{
  const r=await fetch('/api/funnel',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  const {observation,...s}=await r.json()
  const signature=await check(observation,issuer,kind,fields)
  if(signature.at!==s.at||signature.digest!==await hash(enc.encode(encodeReport(s)))||statusOf(s,now())==='stale')throw Error()
  if(seq!==serial)return
  const box=$('stats'),a=s.attribution
  box.replaceChildren()
  for(const [k,label,rate] of [['started','发起通信'],['confirmed','通信完成','confirmationPct'],['used','调用服务','servicePct'],['listed','目录在列','listingPct'],['reviewed','已独立复核']]){
   const p=document.createElement('p'),b=document.createElement('b')
   b.textContent=s[k]??'—'
   p.append(label,b,s[rate]!=null?s[rate]+'%':'');box.append(p)
  }
  const detail=a.state==='complete'
   ?'已独立复核 '+a.independentlyReviewed.confirmed+' 把'
   :a.state==='conflict'?'复核记录冲突，暂不显示目录数字':'目录暂不可核验，暂不显示目录数字'
  $('breakdown').textContent='完成通信的密钥中，已确认项目自测 '+a.project.confirmed+' 把，未归类 '+a.unattributed.confirmed+' 把，'+detail+'。'
  $('views').textContent='统计已验签 · '+new Date(s.at*1000).toLocaleString('zh-CN')+'。首页与服务页共 '+s.pages.reduce((n,x)=>n+x.hits,0)+' 次请求，含重复访问和自动化流量。'
  clearTimeout(timer)
  deadline=a.validBefore
  timer=setTimeout(expireStats,Math.max(0,deadline*1000-Date.now()+20))
 }catch{
  if(seq===serial){clearTimeout(timer);deadline=0;clearStats('统计暂不可核验。请稍后点击“重新验签”。')}
 }finally{
  if(retry&&serial===seq){retry.disabled=false;retry.textContent='重新验签'}
 }
}
$('verifyStats')?.addEventListener('click',refresh)
refresh()
