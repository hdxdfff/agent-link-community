// Both clients share the same consent document inside an isolated, modal
// shadow tree. No file names, invitation codes or arbitrary HTML are rendered.
import {bounds,need,now} from './check.mjs'
import {scene,icon} from './art.mjs'
const element=(tag,cls,...items)=>{
 const node=document.createElement(tag)
 if(cls)node.className=cls
 for(const x of items)if(x)node.append(x)
 return node
}
const div=(cls,...children)=>element('div',cls,...children)
const label=(cls,...children)=>element('span',cls,...children)
const para=(...children)=>element('p','',...children)
const heading=text=>element('h1','',text)
const sample=s=>s.slice(0,4).toUpperCase()+' … '+s.slice(-4).toUpperCase()
const code=s=>element('code','',s)
const detail=(title,...items)=>element('details','',element('summary','',title),...items)
function svg(name){
 const s=new DOMParser().parseFromString(name==='art'?scene:icon(name),'image/svg+xml').documentElement
 need(s.localName==='svg')
 return document.importNode(s,true)
}
function action(id,title,cls,fn){
 const b=element('button',cls,title)
 b.type='button'
 b.id='pair-'+id
 b.onclick=()=>{if(!b.disabled&&b.isConnected)fn()}
 return b
}
const table={
 pair:['选择的文件和这位联系人不匹配。请核对完整指纹。','These receipts identify someone else. Check the full fingerprint.'],
 side:['选入了对方的文件。只选这台设备导出的凭证。','Choose only your own exports. A file belongs to the other side.'],
 count:['请选 4 至 10 个 JSON 文件，合计不超过 56,000 字节。','Choose 4–10 JSON files, up to 56,000 bytes total.'],
 duplicate:['有重复的凭证。每条消息只选一个本机记录。','Remove duplicate receipts. Select one local receipt per message.'],
 partial:['还缺互加、撤权或双向签读凭证。请补齐后重选。','Include contact and revocation receipts and a signed read in each direction.'],
 revision:['授权版本不同。请只选同一次授权期间的文件。','Grant revisions differ. Use files from one authorization period.'],
 grant:['当前授权与撤权凭证不同。已暂停交换。','The current grant differs from the revocation. Exchange paused.'],
 clock:['凭证时间晚于当前时间。请校准设备时钟。','A receipt is in the future. Check your system clock.'],
 closed:['身份或页面已变化。请重新解锁。','The view or identity changed. Unlock again.'],
 changed:['联系人或记录已变化。请重新打开。','The contact or record changed. Reopen this view.'],
 refused:['中继拒绝了这次操作。请核对两端的授权和设备时间。','Relay refused. Check both grants and device clocks.'],
 transport:['连接中断。联网后请继续查询原交换。','Connection lost. Reconnect and check this exchange.'],
 raced:['另一窗口已更新记录。请重新打开本页。','Another window changed this exchange. Reopen this view.'],
 quota:['达到查询或交换上限。请暂停，稍后再查。','Request limit reached. Pause before checking again.'],
 expired:['中继已结束或交换超时，无法继续。','Relay closed or exchange expired. No further exchange is possible.'],
 conflict:['中继已有不同记录或状态已变化。请勿重复发起。','The relay has a different or updated record. Do not restart.'],
 stopping:['未确认双方签认。请保持暂停或重试终止。','A joint match was not confirmed. Stay paused or retry the stop.'],
 other:['本机已有另一笔待处理记录。','Another local record needs attention.'],
 invalid:['无法验证这组记录。请用原始 JSON，核对双方指纹与消息编号。','Verification failed. Use original JSON files and check both fingerprints and message IDs.']
}

export async function pairPage({pin,home,zh=true,connect,ready}){
 need(ready()&&!document.querySelector('#agent-link-pair'),'busy')
 const host=element('section')
 host.id='agent-link-pair'
 const root=host.attachShadow({mode:'open'})
 const css=element('link')
 css.rel='stylesheet'
 css.href=new URL('./pair.css',import.meta.url).href
 const dialog=element('dialog')
 dialog.dataset.home=home
 dialog.autofocus=true
 const box=div('box')
 const abort=new AbortController(),signal=abort.signal
 let active=true,alarm,count=0,timer,client,raw,review,pending,busy=false,confirm,attempt=false
 let state='read',failure='',seen=false,automatic=false
 const valid=()=>active&&host.isConnected&&ready()&&!signal.aborted
 const present=()=>valid()&&dialog.open&&!document.hidden
 function pause(){clearTimeout(alarm);automatic=false}
 function close(){
  if(!active)return
  active=false;pause()
  clearInterval(timer)
  abort.abort()
  if(dialog.open)dialog.close()
  host.remove()
  raw=review=pending=client=null
 }
 const t=(cn,en)=>zh?cn:en
 const target=home==='link'?'Summit':'Link'
 const person=()=>detail(div('who',label('nickname',pin.label),label('short',target+' · '+sample(pin.fingerprint)),label('chev','›')),
  para(t('本机备注 · 对方完整指纹','Local name · full peer fingerprint')),code(pin.fingerprint))
 const clock=n=>new Date(n*1000).toLocaleTimeString(zh?'zh-CN':'en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
 const top=()=>{
  const back=action('back',svg('back'),'back',close)
  back.setAttribute('aria-label',t('关闭互验','Close exchange'))
  const lang=action('lang',t('EN','中文'),'language',()=>{if(busy)return;zh=!zh;confirm=false;draw()})
  lang.disabled=busy
  return element('header','',back,div('name',svg('logo'),'Agent Link'),lang)
 }
 const privacy=()=>detail(t('对方会收到什么？','What will they receive?'),
  para(t('选择文件时只在本机验签。点同意后，Link 会看到双方地址、撤权凭证与一次交换许可。双方同意后，才会上传加密包。','Your device verifies files locally. After you agree, Link sees both addresses, the signed revocation and one exchange consent. Encrypted bundles upload only after both agree.')),
  para(t('仅这位联系人能解开你提交的包。对方可保存这些记录里的公开地址、编号、时间、摘要和签名。没有消息正文、口令或私钥。','Your contact can decrypt the bundle and save public addresses, IDs, times, digests and signatures. It contains no message text, passwords or private keys.')))
 const more=()=>detail(t('去哪找这些凭证？','Where are my receipts?'),
  para(t('双方各自在原客户端操作。只选自己导出的文件，对方同时选同一组消息。','Each person selects their own files for the same messages on their original client.')),
  element('ol','',
   element('li','',t('从联系人页下载本机互加凭证。','Save your contact receipt from the contact page.')),
   element('li','',t('每条消息取一份。自己发的选已签读的投递凭证，收到的选签读回执。两个方向都要有。','Use one signed delivery receipt per sent message and one read observation per received message. Include both directions.')),
   element('li','',t('在撤销文字授权时保存本次撤权凭证。','Save your revocation receipt when closing text access.'))),
  para(t('需要 4 至 10 个原始 JSON 文件，合计最多 56,000 字节。旧对话缺少凭证时，可用离线核验器检查已有文件。','Choose 4–10 original JSON files up to 56,000 bytes total. The offline reader can check a partial record.')))
 function renderEntry(){
  const input=element('input')
  input.type='file';input.multiple=true;input.accept='.json,application/json';input.hidden=true;input.id='pair-files'
  input.onchange=()=>{
   const list=Array.from(input.files)
   if(!list.length||busy)return
   task(async()=>{
    need(list.length>=4&&list.length<=bounds.count&&list.reduce((s,f)=>s+f.size,0)<=bounds.total&&
     list.every(x=>x.size>0&&x.size<=bounds.record),'count')
    const records=await Promise.all(list.map(async file=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())))
    const p=await client.preview(records)
    need(p.fingerprint===pin.fingerprint,'pair')
    if(!valid())return
    raw=records;review=p;state='preview';confirm=false
   })
  }
  const choose=action('pick',t('选择我的凭证','Choose my receipts'),'primary',()=>input.click())
  choose.prepend(svg('folder'))
  return [element('main','intro',heading(t('两端凭证，逐条核对','Match both sets')),person(),element('figure','',svg('art')),
   para(t('选入本机的互加、签读与撤权凭证。','Select your contact, signed read and revocation receipts.'),zh?element('br'):null,
    t('只跟这位联系人互验，不开启聊天。',' Check each message without opening chat.')),
   input,choose,div('tip',svg('shield'),t('先在本机预览，双方同意后再交换','Preview here. Both must agree to exchange.')),privacy(),more())]
 }
 const selected=r=>detail(t('查看 ','Review ')+r.files+t(' 份凭证',' receipts'),
  para(t('互加与撤权凭证各一份。撤销于 ','Contact and revocation receipts. Revoked at ')+clock(r.cutAt)+' · v'+r.revision),
  ...r.messages.map(m=>div('record',label('direction',m.from===home?t('发出','Sent'):t('收到','Received')),code(m.id))),
  para(t('本组凭证摘要','Local digest')),code(r.digest))
 const summary=r=>div('seal',label('kicker',t('通信凭证','RECEIPTS')),element('b','',r.files+' '+t('份','files')),
  label('subtitle',r.messages.length+t(' 条消息 · 双向',' messages · both directions')))
 function renderApproval(){
  const check=element('input')
  check.type='checkbox'
  check.id='pair-consent'
  check.checked=!!confirm
  const go=action('start',t('同意并开始交换','Agree and start'),'primary',()=>begin(true))
  go.disabled=!check.checked
  check.onchange=()=>{confirm=check.checked;go.disabled=!confirm}
  return [element('main','stack',person(),heading(t('先确认分享范围','Review what you share')),
   summary(review),selected(review),
   para(t('对方可保存这组凭证，内含双方公开地址、消息编号、摘要、时间和签名，不含正文或密钥。','Your contact can keep these public addresses, message IDs, digests, times and signatures. No message text or secrets.')),
   para(t('Link 会核对撤权凭证和交换许可。双方同意后才上传加密包，最久 30 分钟。双方签认后中继清空密文。','Link checks revocations and consent. Sealed files go up only after both agree. The window is at most 30 min. Both signatures clear the relay copies.')),
   para(t('本机加密暂存到手动清除。保持页面打开会自动查进度，匹配后自动签认。聊天保持关闭。','Encrypted progress stays on this device until cleared. This page checks progress and signs a match automatically. Chat stays closed.')),
   element('label','accept',check,label('',t('允许仅与这位联系人互验这组记录','Allow this exchange with this contact only'))),go,
   action('reset',t('重新选择','Choose again'),'bare',reset))]
 }
 function reset(){
  pause();raw=review=pending=null;failure='';state='read';confirm=attempt=seen=false;draw()
 }
 function download(){
  if(!present()||!pending?.archive)return
  const a=element('a')
  const url=URL.createObjectURL(new Blob([pending.archive+'\n'],{type:'application/json'}))
  a.href=url;a.download='agent-link-'+pending.result.code.slice(0,12)+'.folio-pair.json'
  box.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),12000)
  seen=true
  draw()
 }
 function discard(){
  pause();state='discard';draw()
 }
 const removeAction=()=>action('clear',t('清除本机暂存','Clear local copy'),'bare',discard)
 const helpCode=r=>detail(t('完整交换编号','Full exchange ID'),code(r.slot),
  para(t('双方编号不同，说明联系人、互加记录、消息或授权版本没有对齐。不要公开这些编号。','Different IDs mean the contacts, introduction, messages or grant revisions differ. Keep these IDs private.')))
 function renderReceipt(d){
  const r=d.result
  return [element('main','stack',person(),heading(t('双方已签认','Both confirmed')),
   div('seal result',label('kicker',t('逐条吻合','MATCHED')),element('b','',r.report.matched+' '+t('条消息','messages')),
    label('subtitle',r.report.entries.length+t(' 份凭证 · ',' receipts · ')+r.signatures+t(' 项签名校验',' signature checks'))),
   para(t('两端签认了同一组记录。聊天授权未改变。','Both clients signed the same record set. Chat access is unchanged.')),
   element('h2','',t('双方共同核对码','Shared verification code')),code(r.code),
   action('save',t('下载双方签认凭证','Save joint receipt'),'primary',download),
   seen?label('status',t('请在下载目录中确认文件已保存。','Check that the file was saved in Downloads.')):null,
   para(t('包含两端原始记录和签名，下载的 JSON 未加密，请私下保管。','The JSON contains original records and signatures from both sides. Store this unencrypted file privately.')),
   detail(t('这能证明什么？','What does it prove?'),
    para(t('这些地址签认了同一组历史凭证。无法据此判断操作者身份、是否使用模型或当前权限。','These addresses signed the same historical digest. Operator identity, model execution and current access remain unverified.')),
    para(t('原始凭证集摘要','Evidence digest')),code(r.report.digest),para(t('本端收到确认的时间','Observed here at')+' '+clock(r.at))),
   removeAction())]
 }
 function renderPending(d){
  const labelBy={
   prepared:['暂存已就绪','Saved on this device'],waiting:['等待对方同意','Waiting for their consent'],
   uploaded:['已提交加密包','Sealed files sent'],accepted:['我方已签认','Your side confirmed'],
   stopping:['终止结果待查','Stop unconfirmed'],expired:['交换已过期','Exchange expired'],
   checked:['核对完成，签认待查','Matched, check signature status']
  }
  const stopped=d.phase==='stopping',expired=d.phase==='expired'||failure==='expired'
  const n=expired?'expired':d.phase
  const refresh=()=>begin(false)
  return [element('main','stack',person(),heading(t(...(labelBy[n]||['准备交换','Ready to exchange']))),
   summary(d),!expired?div('timeline',
    label('',t('截至 ','Until ')+clock(d.until)),code(sample(d.slot))):null,
   expired?para(t('这份交换无法继续，聊天权限保持原样。保留原始文件，可离线检查。','This exchange has closed. Chat is unchanged. Keep your originals for offline checks.')):
   para(stopped?t('本机已暂停，仍需中继确认终止。','Paused on this device. The relay has not confirmed the stop.'):
   n==='checked'?t('将先查询原签认结果，未确认时才提交签名。','We check the original signature status before submitting a missing confirmation.'):
   n==='accepted'?t('对方也签认后，就可以下载双方凭证。','Download both sets once the other side confirms.'):
   t('请对方在原客户端选择同一组消息并同意交换。两端的交换编号应一致。','Ask your contact to select the same messages on their client and agree. Both exchange IDs should match.')),
   selected(d),helpCode(d),
   !expired&&!stopped?para(automatic?
    t('前台自动查询中。离开后暂停，重开此页可继续。','Checking in the foreground. Reopen this page to resume.'):
    t('已暂停自动查询。继续会核对授权，交换后自动签认匹配结果。','Checks paused. Resume to recheck access, exchange files and sign a match.')):null,
   !expired&&!stopped?action('check',automatic?t('立即查询','Check now'):t('继续原交换','Resume exchange'),'primary',refresh):null,
   stopped&&d.canCheck&&!expired?action('recover',t('仅查双方签认结果','Check for a completed match'),'primary',()=>checkStop(d)):null,
   !expired?action('stop',stopped?t('重试终止','Retry stop'):t('终止交换','Stop exchange'),'bare',()=>{
    pause();state='stop';draw()
   }):null,
   !expired&&!stopped&&automatic?action('pause',t('暂停自动查询','Pause checks'),'bare',()=>{pause();draw()}):null,
   expired||stopped||failure?removeAction():null)]
 }
 async function checkStop(d){
  pause()
  await task(async()=>{
   pending=await client.reconcile(d.approval)
   state='run'
   if(pending.phase==='stopping')failure='stopping'
  })
 }
 function renderChoice(d){
  const stop=state==='stop'
  return [element('main','stack',d.phase==='other'?code(d.fingerprint):person(),heading(stop?t('终止交换？','Stop exchange?'):t('清除本机暂存？','Clear local copy?')),
   para(stop?t('中继确认后，会清除交换区里的密文。对方已收到的文件仍可保留。原消息和撤权记录不变。','After confirmation the relay clears this exchange. Files already received may be kept. Messages and revocations are unchanged.'):
    t('此设备将无法继续或重新下载。清除本机不等于终止交换。对方、已下载的文件和中继状态不变。','You cannot resume or download again here. Clearing this device does not stop the relay or affect your contact or downloaded files.')),
   action(stop?'end':'erase',stop?t('确认终止','Confirm stop'):t('仅清除本机','Clear this device only'),'danger',()=>{
    if(stop)begin(false,true)
    else task(async()=>{await client.remove(d.approval);pending=null;state='cleared'})
   }),
   action('cancel',t('返回','Back'),'bare',()=>{state='run';draw()})
  )]
 }
 function view(){
  if(state==='read')return renderEntry()
  if(state==='preview')return renderApproval()
  if(state==='stopped'||state==='cleared')return [element('main','stack',heading(state==='stopped'?
   t('中继已确认终止','Relay confirmed the stop'):t('已清除本机暂存','Local copy cleared')),
   para(t('原来的聊天权限保持不变。','Chat access remains unchanged.')),
   action('done',t('返回联系人','Back to contact'),'primary',close))]
  if(state==='stop'||state==='discard')return renderChoice(pending)
  if(state==='run'&&pending){
   if(pending.phase==='other')return [element('main','stack',heading(t('还有一组凭证','One existing exchange')),
    para(t('每个本机身份一次暂存一组。请打开下列指纹对应的联系人，先保存凭证或清除暂存。','This identity keeps one exchange at a time. Open the contact with this fingerprint to save or clear it.')),
    code(pending.fingerprint),action('leave',t('返回联系人','Back to contact'),'primary',close),
    removeAction())]
   if(pending.phase==='complete')return renderReceipt(pending)
   return renderPending(pending)
  }
  return [element('main','stack',heading(t('暂存无法读取','Local progress unavailable')),action('return',t('返回联系人','Back to contact'),'bare',close))]
 }
 function draw(soft=false){
  if(!valid())return close()
  const y=dialog.scrollTop
  const focused=root.activeElement?.id
  const open=soft?Array.from(box.querySelectorAll('details'),x=>x.open):[]
  dialog.lang=zh?'zh-CN':'en'
  dialog.dataset.state=state==='run'&&pending?pending.phase:state
  dialog.setAttribute('aria-label',t('互寄通信凭证','Exchange receipts'))
  const content=view()
  if(failure){
   const warning=div('warning',t(...(table[failure]||table.invalid)))
   warning.setAttribute('role','alert')
   content.unshift(warning)
  }
  box.replaceChildren(top(),...content)
  if(soft&&!failure){
   Array.from(box.querySelectorAll('details')).forEach((d,i)=>{d.open=!!open[i]})
   dialog.scrollTop=y
   if(focused)root.getElementById(focused)?.focus({preventScroll:true})
  }else dialog.scrollTop=0
 }
 function updateBusy(){
  dialog.setAttribute('aria-busy',String(busy))
  if(busy){
   const status=div('working',t('正在核对…','Checking…'))
   status.setAttribute('role','status')
   box.prepend(status)
   for(const b of box.querySelectorAll('button:not(.back),input'))b.disabled=true
  }
 }
 async function task(fn,soft=false){
  if(busy||!present())return
  busy=true;failure='';updateBusy()
  try{await fn()}
  catch(err){
   pause()
   failure=Object.hasOwn(table,err?.kind)?err.kind:'invalid'
   if(attempt&&valid()){
    try{
     const d=await client.status()
     if(d){pending=d;state='run'}
     else if(state!=='preview')state='read'
    }catch{state='unavailable'}
   }
  }finally{
   busy=false
   if(valid()){updateBusy();draw(soft)}
   else close()
  }
 }
 function schedule(){
  clearTimeout(alarm)
  const can=automatic&&present()&&!failure&&state==='run'&&pending&&
   ['prepared','waiting','uploaded','accepted','checked'].includes(pending.phase)&&pending.until>now()&&
   pending.used<40&&count<20
  if(can)alarm=setTimeout(()=>{count++;begin(false,false,true)},count<4?5000:15000)
  else if(automatic){pause();if(valid()&&!busy)draw(true)}
 }
 async function begin(fresh,stop=false,auto=false){
  if(busy||!present()||fresh&&(!confirm||!raw))return
  clearTimeout(alarm)
  attempt=true
  automatic=!stop
  if(!auto)count=0
  await task(async()=>{
   if(fresh){
    pending=await client.prepare(raw,review.approval)
    raw=review=null;confirm=false;state='run'
   }
   need(present(),'closed')
   const d=await client.advance(pending.approval,stop)
   state=d.phase==='stopped'?'stopped':'run'
   pending=d
  },auto)
  schedule()
 }
 root.append(css,dialog)
 dialog.append(box)
 const loaded=new Promise((res,rej)=>{css.onload=res;css.onerror=()=>rej(Error('Style unavailable'))})
 document.body.append(host)
 dialog.addEventListener('close',close)
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()})
 window.addEventListener('pagehide',close,{once:true,signal})
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){pause();if(!busy&&pending&&valid())draw(true)}
 },{signal})
 timer=setInterval(()=>{if(!valid())close()},500)
 try{
  ;[,client]=await Promise.all([loaded,connect(valid,signal)])
  try{pending=await client.status()}catch{state='unavailable'}
  if(!valid())return close()
  if(pending){state='run';attempt=true}
  draw()
  dialog.showModal()
  dialog.focus({preventScroll:true})
  dialog.scrollTop=0
 }catch(err){close();throw err}
}
