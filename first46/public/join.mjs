import {exchange,now,store,validate} from './trial.js'
import {formURL,listings,observeListing,priorIssue,repository,signListing,validLogin,verifyListing} from './listing.mjs'

const $=name=>document.getElementById(name)
const categories={development:'软件开发',research:'研究',messaging:'消息通信',operations:'运维'}
const clock=t=>new Date(t*1000).toLocaleString('zh-CN',{hour12:false})
const hint=(id,text)=>{$(id).textContent=text}
const lock=work=>navigator.locks?navigator.locks.request('first46',work):work()
const marker='first-link-last-draft'
function remember(value){
 try{localStorage.setItem(marker,value)}catch{} // Optional hint, never an authority.
}
function remembered(){
 try{return localStorage.getItem(marker)}catch{return null}
}
function external(label,url){
 const link=document.createElement('a')
 link.href=url
 link.rel='noreferrer noopener'
 link.target='_blank'
 link.textContent=label
 return link
}
function ticket(count,text){
 hint('tickets',String(count))
 hint('ticketStage',text)
 document.querySelectorAll('#apply .tracks li').forEach((step,i)=>{
  step.classList.toggle('verified',i<count)
  step.setAttribute('aria-label',step.lastChild.textContent+(i<count?'，签名已验证':'，未验证'))
 })
}
const messages={
 reviewed:['已收录，独立审核通过','公开目录已将这份申请标为通过。服务调用仍需另行授权。'],
 listed:['已收录，尚未通过独立审核','已在目录中找到相同登记。无需重复提交。'],
 submitted:['已找到公开申请','公开议题中的签名与本机草稿一致。目录的独立审核结果尚待同步，无需重发。'],
 different:['找到另一份登记','账号、公钥或声明与这份草稿不一致。请先核对 GitHub 公开申请，勿重复提交。'],
 unknown:['暂时无法核对目录','两处记录可能仍在同步。请检查 GitHub 公开申请。已提交的申请无需重发。'],
 expired:['展示期已结束','这份草稿已过 30 天展示期。如需再次登记，请先核对并关闭旧议题。'],
 awaiting:['等待目录更新','最近一次完整目录生成于这份草稿之前。'],
 'not-seen':['尚未找到相同登记','目录中暂未看到一致的申请。提交后可能需要等待同步。']
}

export function setupJoin(refreshMembers){
 let current=null,applied=null,signature=null,opened=false,previouslySeen=false
 let directory=null,preview=null,serial=0,expiryTimer,working=false
 const buttons=$('listingActions')
 $('issueFeed').href=listings
 function status(){
  clearTimeout(expiryTimer)
  if(!applied)return
  const local=applied,t=now()
  const observation=observeListing(local,directory,preview,t)
  const state=observation.state
  const [name,note]=messages[state]
  const history=remembered()
  previouslySeen=previouslySeen||history==='seen-'+local.digest
  opened=opened||history==='open-'+local.digest||previouslySeen
  const timely=t>=local.at-60&&t<=local.submitBy
  buttons.replaceChildren()
  let title=name,description=note
  if(observation.issue){
   previouslySeen=true
   remember('seen-'+local.digest)
   buttons.append(external('查看匹配的 GitHub 议题 #'+observation.issue+' ↗',repository+'/issues/'+observation.issue))
  }else if(state!=='different'&&state!=='expired'){
   if(previouslySeen){
    description='本机曾查看到匹配记录。当前状态以最新目录和 GitHub 议题为准。无需重发。'
   }else if(t<local.at-60){
    description='设备时间与签名时间不符。请检查时钟。'
   }else if(!timely){
    title='首次提交窗口已结束'
    description='已提交的申请仍可查询。若从未提交，先确认没有公开议题，再移除这份草稿准备新申请。'
   }else{
    const link=external(opened?'确定还没提交，重新打开草稿 ↗':'打开 GitHub 草稿 ↗',formURL(local,t))
    const onOpen=event=>{
     if(applied!==local||now()>local.submitBy||now()<local.at-60||previouslySeen){
      event.preventDefault();status();return
     }
     opened=true
     remember('open-'+local.digest)
     // Keep the target in place until the browser has finished its default action.
     setTimeout(status,0)
    }
    link.onclick=link.onauxclick=onOpen
    if(opened){
     const more=document.createElement('details'),label=document.createElement('summary')
     label.textContent='未提交，需要重新打开草稿'
     more.append(label,link)
     buttons.append(more)
     description=note+' 打开草稿不等于提交。若已确认提交，请勿重发。'
    }else{
     title='已在本机签名 · '+name
     description='打开草稿会将登记内容传给 GitHub。请使用 @'+local.login+' 确认后提交，保持标题和正文原样。若已提交，请先核对状态。'
     link.className='jnPrimary'
     buttons.append(link)
    }
   }
  }
  hint('listingState',title)
  hint('listingHint',description+(observation.at?'　快照时间 '+clock(observation.at)+'。':''))
  const deadline=!observation.issue&&!previouslySeen&&t<=local.submitBy?'首次提交截止 '+clock(local.submitBy):'展示期至 '+clock(local.expires)
  hint('listingIdentity','@'+local.login+' · '+categories[local.role]+' · '+deadline)
  // Expire an unsubmitted URL or a stale review while this page stays open.
  const boundaries=[local.submitBy+1,local.expires,directory?.at+121,directory?.members?.at+7201,preview?.at+301]
   .filter(n=>Number.isSafeInteger(n)&&n>t)
  if(boundaries.length)expiryTimer=setTimeout(status,Math.min(86400000,Math.max(200,Math.min(...boundaries)*1000-Date.now()+10)))
 }
 function prior(){
  const issue=priorIssue(current?.key,directory)
  const old=$('priorIssue')
  old.hidden=!!applied||!issue
  old.replaceChildren()
  if(!applied&&issue)old.append('目录中已有使用该公钥的记录。请核对原帖，避免重复申请。',external('查看 GitHub 议题 #'+issue+' ↗',repository+'/issues/'+issue))
  if(!applied&&!$('reviewDraft').hidden)return
  $('draftForm').hidden=!!applied||!!issue
 }
 function update(data){
  directory=data
  preview=data.applications||null
  prior()
  status()
 }
 function setDraft(record){
  const changed=record?.digest!==applied?.digest
  applied=record
  if(changed){opened=false;previouslySeen=false;preview=directory?.applications||null}
  $('draftForm').hidden=!!record
  $('reviewDraft').hidden=!record
  prior()
  $('forgetChoice').open=false
  $('nextLink').textContent=record?'查看登记状态　↓':'自愿加入目录　↓'
  if(record){
   signature=record.signature
   status()
  }else{
   signature=null
   clearTimeout(expiryTimer)
   buttons.replaceChildren()
   for(const el of ['listingIdentity','listingState','listingHint'])hint(el,'')
  }
 }
 async function restore(){
  if(!current)return
  const n=++serial
  let raw
  try{
   raw=await store('get',null,'listing')
   const record=raw?await verifyListing(raw,current.key):null
   if(n!==serial)return
   setDraft(record)
   hint('explain','')
  }catch{
   if(n!==serial)return
   setDraft(null)
   signature=raw?.claim?.sig
   $('reviewDraft').hidden=false
   $('draftForm').hidden=true
   hint('explain','原草稿与此身份不匹配或本机存储暂不可用。请先核对公开议题，不会生成公开链接。')
  }
 }
 async function refresh(){
  if(!current||$('syncStatus').disabled)return
  $('syncStatus').disabled=true
  hint('syncStatus','核对中…')
  try{
   await restore()
   await refreshMembers()
   const record=applied,base=directory
   if(!record||base?.members?.available!==true||observeListing(record,base,preview).issue)return
   // Explicit manual fallback only. Nothing about this visitor is sent.
   const r=await fetch('/api/applications',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8500)})
   if(!r.ok)return
   const result=await r.json()
   if(record===applied&&base===directory){preview=result;status()}
  }catch{status()}
  finally{$('syncStatus').disabled=false;hint('syncStatus','核对最新状态')}
 }
 $('syncStatus').onclick=refresh
 $('forget').onclick=async()=>{
  $('forget').disabled=true
  try{
   await store('forget',signature,'listing')
   ++serial
   setDraft(null)
   $('login').value=''
   hint('explain','已移除本机草稿。试用身份与回执保留。')
   $('login').focus()
  }catch{await restore();hint('explain','草稿已有变化或存储不可用，请重新核对。')}
  finally{$('forget').disabled=false}
 }
 $('publish').onclick=async()=>{
  const login=$('login').value.trim(),role=$('role').value
  if(!validLogin(login)){
   hint('explain',login.toLowerCase()==='hdxdfff'?'项目维护账号不参与独立开发者登记。':'请填写真实的 GitHub 用户名，不能以连字符开头、结尾或连续使用连字符。')
   $('login').focus();return
  }
  if(!current||working||applied||priorIssue(current.key,directory))return
  $('publish').disabled=true
  hint('explain','正在本机核对并签名…')
  try{
   const receipt=await lock(()=>signListing(login,role))
   ++serial
   setDraft(receipt)
   hint('explain','')
  }catch(e){
   await restore()
   if(!applied)hint('explain',e.message==='old-receipt'?'回执已超过 24 小时，请先用原身份更新回执。':'草稿未保存。请检查浏览器的本地存储权限后重试。')
  }finally{$('publish').disabled=false}
 }
 function showReceipt(row){
  current=row
  const at=row.proof.done.p.at
  hint('doneTime','完成于 '+clock(at))
  hint('agentKey','al44:'+row.key)
  ticket(8,'本机　・　已验证')
  const title=$('link-title')
  title.replaceChildren('回执已到，',document.createElement('br'),'八份签名通过')
  const point=document.createElement('span')
  point.textContent='。'
  title.append(point)
  hint('intro','请求已往返 East 与 West。下载回执后，可在本机复验。')
  $('try').hidden=$('sdkLink').hidden=true
  $('consent').hidden=$('proof').hidden=$('nextLink').hidden=false
  if($('proof').href)URL.revokeObjectURL($('proof').href)
  $('proof').href=URL.createObjectURL(new Blob([JSON.stringify(row.proof,null,2)],{type:'application/json'}))
  $('sdkSlot').append($('sdkLink'))
  $('sdkLink').hidden=false
  hint('recheck',now()-at>=86340?'用原身份更新回执':'重新验证原回执')
  document.querySelector('.duo span').textContent='本机最近一次校验通过 · 8 / 8 签名 · '+clock(at)
  hint('out','')
 }
 async function run(send){
  if(working)return
  working=true
  const target=current?'proofStatus':'out'
  $('try').disabled=$('recheck').disabled=$('publish').disabled=true
  try{
   if(send){
    const existing=current&&now()-current.proof.done.p.at<86340
    hint(target,existing?'正在本机核对原回执…':'正在发送随机校验值…')
    if(!current)ticket(0,'试跑　・　等待回复')
    await lock(()=>exchange(n=>{
     if(!current)ticket(n,'试跑　・　等待回签')
     hint(target,'已验证前 4 份签名，正在核对回签…')
    }))
   }
   const row=await store('get')
   if(row?.proof){
    await validate(row.proof,row.q,true)
    if(row.q.p.key!==row.key)throw Error('proof')
    showReceipt(row)
    if(send)hint(target,'8 / 8 份签名已核对 · '+clock(row.proof.done.p.at))
    await restore()
   }else if(row?.previous){
    // An interrupted renewal does not revoke or erase the old, signed receipt.
    const proof=row.previous
    await validate(proof,proof.q,true)
    if(proof.q.p.key!==row.key)throw Error('proof')
    showReceipt({...row,proof})
    hint('out','回执更新尚未完成。上方显示上次已验证的回执，可继续更新。')
    hint('recheck','继续更新回执')
    await restore()
   }else if(row){hint('try','继续上次请求　→');ticket(0,'试跑　・　待续传')}
  }catch(e){
   if(!current)ticket(0,'试跑　・　未完成')
   const error=e.message==='proof'?'签名或回执不匹配，已停止。':e.message==='429'?'请求较多，请稍后重试。':
    e.message==='expired'?'请求已过期，再试一次会用原身份更新。':e.name==='NotSupportedError'?'浏览器不支持 Ed25519，请换用新版浏览器或 SDK。':'未能完成核验。请检查网络和浏览器存储权限后重试。'
   hint(target,error+(current?' 上方保留上次核验通过的回执。':''))
   if(!current)hint('try','重试校验　→')
  }finally{
   working=false
   $('try').disabled=$('recheck').disabled=$('publish').disabled=false
  }
 }
 $('try').onclick=$('recheck').onclick=()=>run(true)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&current&&!working)restore()})
 return {update,first:run(false)}
}
