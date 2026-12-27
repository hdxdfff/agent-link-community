import {phrase} from './locale.mjs'
import {exchange,now,store,validate} from './trial.js'
import {formURL,listings,observeListing,priorIssue,previewUntil,publicPreview,repository,signListing,validLogin,verifyListing} from './listing.mjs'

const $=name=>document.getElementById(name)
const categories={development:phrase('软件开发','Development'),research:phrase('研究','Research'),messaging:phrase('消息通信','Messaging'),operations:phrase('运维','Operations')}
const clock=t=>new Date(t*1000).toLocaleString(document.documentElement.lang,{
 year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',
 hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'shortOffset'
})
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
  step.setAttribute('aria-label',step.lastChild.textContent+(i<count?phrase('，签名已验证',', signature verified'):phrase('，未验证',', unverified')))
 })
}
const messages={
 limited:[phrase('公开查询受限','Public lookup rate limited'),phrase('暂时无法确认原议题。','Unable to check the original issue. ')],
 'retry-ready':[phrase('可重新核对','Ready to check again'),phrase('点击下方按钮核对最新状态。','Use the status button below to check again. ')],
 reviewed:[phrase('已收录，独立审核通过','Listed and independently reviewed'),phrase('公开目录已将这份申请标为通过。服务调用仍需另行授权。','This application passed independent review. Using services still requires separate approval.')],
 listed:[phrase('已收录，尚未通过独立审核','Listed, awaiting independent review'),phrase('已在目录中找到相同登记。无需重复提交。','We found this listing in the directory. You only need to submit once.')],
 submitted:[phrase('已找到公开申请','Public application found'),phrase('公开议题中的签名与本机草稿一致。目录的独立审核结果尚待同步，无需重发。','The GitHub signature matches your saved draft. Directory review is pending. No need to resubmit.')],
 different:[phrase('找到另一份登记','A different listing was found'),phrase('账号、公钥或声明与这份草稿不一致。请先核对 GitHub 公开申请，勿重复提交。','The account, key or claim differs from this draft. Check the GitHub issue before applying again.')],
 unknown:[phrase('暂时无法核对目录','Directory unavailable'),phrase('两处记录可能仍在同步。请检查 GitHub 公开申请。已提交的申请无需重发。','The two records may still be syncing. Check your GitHub issue before trying again.')],
 expired:[phrase('展示期已结束','Listing expired'),phrase('这份草稿已过 30 天展示期。如需再次登记，请先核对并关闭旧议题。','The 30-day listing period has ended. To apply again, review and close the old issue first.')],
 awaiting:[phrase('等待目录更新','Waiting for a directory update'),phrase('最近一次完整目录生成于这份草稿之前。','The latest complete directory predates this draft.')],
 'not-seen':[phrase('尚未找到相同登记','No matching listing yet'),phrase('目录中暂未看到一致的申请。提交后可能需要等待同步。','New applications can take time to appear in the directory.')]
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
   buttons.append(external(phrase('查看匹配的 GitHub 议题 #','View matching GitHub issue #')+observation.issue+' ↗',repository+'/issues/'+observation.issue))
  }else if(state!=='different'&&state!=='expired'){
   if(previouslySeen){
    description=phrase('本机曾查看到匹配记录。当前状态以最新目录和 GitHub 议题为准。无需重发。','A match was previously seen here. Check the current directory and GitHub issue before submitting again.')
   }else if(t<local.at-60){
    description=phrase('设备时间与签名时间不符。请检查时钟。','The device clock differs from the signature time. Check your clock.')
   }else if(!timely){
    title=phrase('首次提交窗口已结束','The submission window has closed')
    description=phrase('已提交的申请仍可查询。若从未提交，先确认没有公开议题，再移除这份草稿准备新申请。','Submitted entries are still searchable. If you never submitted, check for an existing issue before clearing this draft and starting again.')
   }else{
    const link=external(opened?phrase('确定还没提交，重新打开草稿 ↗','I have not submitted yet. Reopen the draft ↗'):phrase('打开 GitHub 草稿 ↗','Open GitHub draft ↗'),formURL(local,t))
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
     label.textContent=phrase('未提交，需要重新打开草稿','I need to reopen an unsubmitted draft')
     more.append(label,link)
     buttons.append(more)
     description=note+phrase(' 打开草稿不等于提交。若已确认提交，请勿重发。',' You still need to submit the draft on GitHub. If you already have, skip this step.')
    }else{
     title=phrase('已在本机签名 · ','Signed locally · ')+name
     description=phrase('打开草稿会将登记内容传给 GitHub。请使用 @','Opening the draft sends your listing to GitHub. Review it as @')+local.login+phrase(' 确认后提交，保持标题和正文原样。若已提交，请先核对状态。',' and submit without editing the title or body. Already submitted? Check its status first.')
     link.className='jnPrimary'
     buttons.append(link)
    }
   }
  }
  if(state==='limited'||state==='retry-ready'){
   if(timely||previouslySeen){
    title=name
    description=opened?note:description+' '
   }else description+=' '+note
   if(state==='limited'){
    const time=clock(observation.retryAt)
    description+=phrase('请在 '+time+' 后再核对。','Check again after '+time+'.')
   }
   if(opened)description+=phrase('已提交请查原议题，无需重发。',' If you already applied, check your original issue. Do not resubmit.')
  }
  hint('listingState',title)
  hint('listingHint',description+(observation.at?phrase('　快照时间 ',' Snapshot from ')+clock(observation.at)+phrase('。','.'):''))
  const deadline=!observation.issue&&!previouslySeen&&t<=local.submitBy?phrase('首次提交截止 ','Submit by ')+clock(local.submitBy):phrase('展示期至 ','Listed until ')+clock(local.expires)
  hint('listingIdentity','@'+local.login+' · '+categories[local.role]+' · '+deadline)
  // Expire an unsubmitted URL or a stale review while this page stays open.
  const boundaries=[local.submitBy+1,local.expires,directory?.at+121,directory?.members?.at+7201,directory?.members?.validUntil,previewUntil(preview,t),observation.retryAt]
   .filter(n=>Number.isSafeInteger(n)&&n>t)
  if(boundaries.length)expiryTimer=setTimeout(status,Math.min(86400000,Math.max(200,Math.min(...boundaries)*1000-Date.now()+10)))
 }
 function prior(){
  const issue=priorIssue(current?.key,directory)
  const old=$('priorIssue')
  old.hidden=!!applied||!issue
  old.replaceChildren()
  if(!applied&&issue)old.append(phrase('目录中已有使用该公钥的记录。请核对原帖，避免重复申请。','A listing already uses this public key. Check the original issue before applying again. '),external(phrase('查看 GitHub 议题 #','View GitHub issue #')+issue+' ↗',repository+'/issues/'+issue))
  if(!applied&&!$('reviewDraft').hidden)return
  $('draftForm').hidden=!!applied||!!issue
 }
 function update(data){
  directory=data
  preview=data.applications||publicPreview.failure()
  prior()
  status()
 }
 function setDraft(record){
  const changed=record?.digest!==applied?.digest
  applied=record
  if(changed){opened=false;previouslySeen=false;preview=directory?.applications||publicPreview.failure()}
  $('draftForm').hidden=!!record
  $('reviewDraft').hidden=!record
  prior()
  $('forgetChoice').open=false
  $('nextLink').textContent=record?phrase('查看登记状态　↓','Check listing status ↓'):phrase('自愿加入目录　↓','Optional public listing ↓')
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
   hint('explain',phrase('原草稿与此身份不匹配或本机存储暂不可用。请先核对公开议题，不会生成公开链接。','The draft belongs to another identity or local storage is unavailable. Check GitHub first. No link has been created.'))
  }
 }
 async function refresh(){
  if(!current||$('syncStatus').disabled)return
  $('syncStatus').disabled=true
  hint('syncStatus',phrase('核对中…','Checking…'))
  try{
   await restore()
   await refreshMembers()
   const record=applied,base=directory
   if(!record||base?.members?.available!==true||observeListing(record,base,preview).issue)return
   // Explicit manual fallback only. Nothing about this visitor is sent.
   const result=await publicPreview.read({manual:true})
   if(record===applied&&base===directory){preview=result;status()}
  }catch{status()}
  finally{$('syncStatus').disabled=false;hint('syncStatus',phrase('核对最新状态','Check latest status'))}
 }
 $('syncStatus').onclick=refresh
 $('forget').onclick=async()=>{
  $('forget').disabled=true
  try{
   await store('forget',signature,'listing')
   ++serial
   setDraft(null)
   $('login').value=''
   hint('explain',phrase('已移除本机草稿。试用身份与回执保留。','Local draft removed. Your trial identity and receipt are still here.'))
   $('login').focus()
  }catch{await restore();hint('explain',phrase('草稿已有变化或存储不可用，请重新核对。','Your draft changed or storage is unavailable. Check its status again.'))}
  finally{$('forget').disabled=false}
 }
 $('publish').onclick=async()=>{
  const login=$('login').value.trim(),role=$('role').value
  if(!validLogin(login)){
   hint('explain',login.toLowerCase()==='hdxdfff'?phrase('项目维护账号不参与独立开发者登记。','The project maintainer account cannot register as an independent developer.'):phrase('请填写真实的 GitHub 用户名，不能以连字符开头、结尾或连续使用连字符。','Use your GitHub username. Avoid leading, trailing or consecutive hyphens.'))
   $('login').focus();return
  }
  if(!current||working||applied||priorIssue(current.key,directory))return
  $('publish').disabled=true
  hint('explain',phrase('正在本机核对并签名…','Checking and signing locally…'))
  try{
   const receipt=await lock(()=>signListing(login,role))
   ++serial
   setDraft(receipt)
   hint('explain','')
  }catch(e){
   await restore()
   if(!applied)hint('explain',e.message==='old-receipt'?phrase('回执已超过 24 小时，请先用原身份更新回执。','This receipt is over 24 hours old. Refresh it with the same identity first.'):phrase('草稿未保存。请检查浏览器的本地存储权限后重试。','Could not save this draft. Check local storage permissions and retry.'))
  }finally{$('publish').disabled=false}
 }
 function showReceipt(row){
  current=row
  const at=row.proof.done.p.at
  hint('doneTime',phrase('完成于 ','Completed ')+clock(at))
  hint('agentKey','al44:'+row.key)
  ticket(8,phrase('本机　・　已验证','Verified here'))
  const title=$('link-title')
  title.replaceChildren(phrase('回执已到，','Receipt in.'),document.createElement('br'),phrase('八份签名通过','All eight verified'))
  const point=document.createElement('span')
  point.textContent=phrase('。','.')
  title.append(point)
  hint('intro',phrase('请求已往返 East 与 West。下载回执后，可在本机复验。','East and West returned the receipt. Download it to verify the signatures offline.'))
  $('try').hidden=$('sdkLink').hidden=true
  $('consent').hidden=$('proof').hidden=$('nextLink').hidden=false
  if($('proof').href)URL.revokeObjectURL($('proof').href)
  $('proof').href=URL.createObjectURL(new Blob([JSON.stringify(row.proof,null,2)],{type:'application/json'}))
  $('sdkSlot').append($('sdkLink'))
  $('sdkLink').hidden=false
  hint('recheck',now()-at>=86340?phrase('用原身份更新回执','Refresh with this identity'):phrase('重新验证原回执','Verify this receipt again'))
  document.querySelector('.duo span').textContent=phrase('本机最近一次校验通过 · 8 / 8 签名 · ','Last local check · 8 / 8 signatures · ')+clock(at)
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
    hint(target,existing?phrase('正在本机核对原回执…','Verifying the saved receipt locally…'):phrase('正在发送随机校验值…','Sending a random challenge…'))
    if(!current)ticket(0,phrase('试跑　・　等待回复','Waiting'))
    await lock(()=>exchange(n=>{
     if(!current)ticket(n,phrase('试跑　・　等待回签','Verifying'))
     hint(target,phrase('已验证前 4 份签名，正在核对回签…','Four signatures checked. Verifying the return trip…'))
    }))
   }
   const row=await store('get')
   if(row?.proof){
    await validate(row.proof,row.q,true)
    if(row.q.p.key!==row.key)throw Error('proof')
    showReceipt(row)
    if(send)hint(target,phrase('8 / 8 份签名已核对 · ','8 / 8 signatures verified · ')+clock(row.proof.done.p.at))
    await restore()
   }else if(row?.previous){
    // An interrupted renewal does not revoke or erase the old, signed receipt.
    const proof=row.previous
    await validate(proof,proof.q,true)
    if(proof.q.p.key!==row.key)throw Error('proof')
    showReceipt({...row,proof})
    hint('out',phrase('回执更新尚未完成。上方显示上次已验证的回执，可继续更新。','The last verified receipt is still here. You can resume the interrupted refresh.'))
    hint('recheck',phrase('继续更新回执','Resume refresh'))
    await restore()
   }else if(row){hint('try',phrase('继续上次请求　→','Resume request →'));ticket(0,phrase('试跑　・　待续传','Paused'))}
  }catch(e){
   if(!current)ticket(0,phrase('试跑　・　未完成','Incomplete'))
   const error=e.message==='proof'?phrase('签名或回执不匹配，已停止。','Signature or receipt mismatch. Stopped.'):e.message==='429'?phrase('请求较多，请稍后重试。','Too many requests. Try again shortly.'):
    e.message==='expired'?phrase('请求已过期，再试一次会用原身份更新。','This request expired. Retry with the same identity to refresh it.'):e.name==='NotSupportedError'?phrase('浏览器不支持 Ed25519，请换用新版浏览器或 SDK。','This browser does not support Ed25519. Update it or try the SDK.'):phrase('未能完成核验。请检查网络和浏览器存储权限后重试。','Check the connection and local storage permissions before retrying.')
   hint(target,error+(current?phrase(' 上方保留上次核验通过的回执。',' The previous verified receipt remains visible.'):''))
   if(!current)hint('try',phrase('重试校验　→','Retry verification →'))
  }finally{
   working=false
   $('try').disabled=$('recheck').disabled=$('publish').disabled=false
  }
 }
 $('try').onclick=$('recheck').onclick=()=>run(true)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&current&&!working)restore()})
 return {update,first:run(false)}
}
