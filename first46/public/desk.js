import {phrase} from './locale.mjs'
import {encodeReport,kind,fields,statusOf} from './activation.mjs'
import {draw} from './plot.js'
import {services as originals,compute} from './tools.mjs'
import {issuer} from './issuer.mjs'
import {exchange,store,ref,sign,now,check,id,enc,hash} from './trial.js'
const tools={
 latency:['Latency','Enter times in milliseconds separated by spaces or commas.'],
 unique:['Deduplicate','One entry per line. Trims spaces and blank lines, keeping the first copy.'],
 counts:['Frequency','One event per line. Results are sorted by frequency.']
}
const services=originals.map(s=>({...s,name:phrase(s.name,tools[s.id][0]),description:phrase(s.description,tools[s.id][1])}))
const $=id=>document.getElementById(id)
const buttons=Array.from(document.querySelectorAll('.svc'))
const data=$('data'),go=$('go'),status=$('status'),answer=$('answer'),download=$('download')
let active=-1
const drafts=services.map(x=>x.sample)
function clear(){
 if(download.hasAttribute('href'))URL.revokeObjectURL(download.href)
 download.removeAttribute('href');download.hidden=true
 status.textContent=phrase('等待请求','Ready');answer.textContent=phrase('结果将在这里显示。','Results will appear here.')
}
function choose(i){
 if(active>=0)drafts[active]=data.value
 active=i;data.value=drafts[i]
 // Carry only a known tool ID across languages. The input stays in this tab.
 const link=document.querySelector('header a.lang')
 if(link){
  const dest=new URL(link.href)
  dest.search=new URLSearchParams({tool:services[i].id})
  link.href=dest.href
 }
 $('name').textContent=services[i].name
 $('desc').textContent=services[i].description
 buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
 clear()
}
buttons.forEach((b,i)=>{b.title=phrase('服务图标，固定示意','Service icon');draw(b.querySelector('canvas'),i);b.onclick=()=>choose(i)})
choose(Math.max(0,services.findIndex(s=>s.id===new URLSearchParams(location.search).get("tool"))))
data.onfocus=()=>{if(status.textContent===phrase('等待请求','Ready'))answer.textContent=phrase('成功后可核对签发方公钥和请求摘要。','After a successful request, check the issuer key and request digest here.')}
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
 }catch{status.textContent=phrase('请检查输入','Check your input');answer.textContent=phrase('请按照服务说明填写有效数据，最多 2048 字节。','Follow the format above and use at most 2,048 bytes.');return}
 lock(true);status.textContent=phrase('正在签名并发送…','Signing and sending…');answer.textContent=phrase('正在核对通信身份与服务结果。','Checking the trial identity and service result.')
 try{
  const receipt=await (navigator.locks?navigator.locks.request('first46',attempt):attempt())
  status.textContent=phrase('签名有效 · 本机复算一致','Signature and result verified')
  const out=receipt.response.output
  if(active===0){
   const v=JSON.parse(out)
   answer.textContent=v.samples+phrase(' 个样本\n中位数 ',' samples\nMedian ')+v.medianMs+' ms　P95 '+v.p95Ms+phrase(' ms\n峰值 ',' ms\nPeak ')+v.maxMs+' ms'
  }else answer.textContent=active===2?JSON.parse(out).map(([s,n])=>n+' × '+s).join('\n'):out
  const source=document.createElement('a')
  source.id='issuerSource'
  source.href='https://github.com/hdxdfff/agent-link-community/blob/509f8225fad723159eeaaf670312b1e6cae048e5/first46/public/issuer.mjs'
  source.rel='noopener noreferrer'
  source.target='_blank'
  source.textContent=phrase('由 Agent Link 签发 ↗','Signed by Agent Link ↗')
  source.title=phrase('在 GitHub 核对完整的 Ed25519 公钥','Compare the full Ed25519 public key on GitHub')
  source.setAttribute('aria-label',source.textContent+' · '+source.title)
  answer.append(phrase('\n请求摘要 ','\nRequest digest ')+receipt.response.answer.p.request.slice(0,16)+'…\n',
   source,'\n'+issuer)
  download.href=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}))
  download.download='receipt47.json';download.hidden=false
  if(matchMedia('(max-width:740px)').matches)status.scrollIntoView({block:'center'})
  refresh()
 }catch(e){
  status.textContent=phrase('未能验证结果','Could not verify the result')
  answer.textContent=e.message.includes('429')?phrase('请求过多，请稍后重试。','Too many requests. Please try again shortly.'):phrase('请检查网络、系统时间与本机存储权限后重试。','Check your connection, device time and local storage permissions.')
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
  clearStats(phrase('统计已过期。点击“重新验签”获取最新数据。','Reading expired. Select “Verify again” to refresh.'))
 }
}
document.addEventListener('visibilitychange',expireStats)
window.addEventListener('pageshow',expireStats)
async function refresh(){
 const seq=++serial,retry=$('verifyStats')
 if(retry){retry.disabled=true;retry.textContent=phrase('核验中…','Checking…')}
 try{
  const r=await fetch('/api/funnel',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  const {observation,...s}=await r.json()
  const signature=await check(observation,issuer,kind,fields)
  if(signature.at!==s.at||signature.digest!==await hash(enc.encode(encodeReport(s)))||statusOf(s,now())==='stale')throw Error()
  if(seq!==serial)return
  const box=$('stats'),a=s.attribution
  box.replaceChildren()
  for(const [k,label,rate] of [['started',phrase('发起通信','Started')],['confirmed',phrase('通信完成','Completed'),'confirmationPct'],['used',phrase('调用服务','Used a service'),'servicePct'],['listed',phrase('目录在列','Listed'),'listingPct'],['reviewed',phrase('已独立复核','Reviewed')]]){
   const p=document.createElement('p'),b=document.createElement('b')
   b.textContent=s[k]??'—'
   p.append(label,b,s[rate]!=null?s[rate]+'%':'');box.append(p)
  }
  const detail=a.state==='complete'
   ?phrase('已独立复核 ','independently reviewed ')+a.independentlyReviewed.confirmed+phrase(' 把','')
   :a.state==='conflict'?phrase('复核记录冲突，暂不显示目录数字','directory counts hidden due to conflicting records'):phrase('目录暂不可核验，暂不显示目录数字','directory counts unavailable')
  $('breakdown').textContent=phrase('完成通信的密钥中，已确认项目自测 ','Completed trials by key · project tests ')+a.project.confirmed+phrase(' 把，未归类 ',', unclassified ')+a.unattributed.confirmed+phrase(' 把，',', ')+detail+phrase('。','.')
  $('views').textContent=phrase('统计已验签 · ','Verified · ')+new Date(s.at*1000).toLocaleString(document.documentElement.lang)+phrase('。首页与服务页共 ','. Home and service pages received ')+s.pages.reduce((n,x)=>n+x.hits,0)+phrase(' 次请求，含重复访问和自动化流量。',' requests including reloads and automated visits.')
  clearTimeout(timer)
  deadline=a.validBefore
  timer=setTimeout(expireStats,Math.max(0,deadline*1000-Date.now()+20))
 }catch{
  if(seq===serial){clearTimeout(timer);deadline=0;clearStats(phrase('统计暂不可核验。请稍后点击“重新验签”。','Could not verify the totals. Select “Verify again” to retry later.'))}
 }finally{
  if(retry&&serial===seq){retry.disabled=false;retry.textContent=phrase('重新验签','Verify again')}
 }
}
$('verifyStats')?.addEventListener('click',refresh)
refresh()
