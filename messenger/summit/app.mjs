import pins from './pins.mjs'
import {pairPage} from '../../delivery/pair/page.mjs'
import {vault} from './vault.mjs'
import {mailbox} from './mail.mjs'
import {preview,join,requireThat as need,time,textOnly,equalGrant} from './policy.mjs'
import {cancellable} from '../../delivery/state.mjs'
import {zh,say as t,toggle,explain,timeLabel} from './strings.mjs'
const by=id=>document.getElementById(id)
const desk=by('desk'),guide=by('guide'),notice=by('notice'),alert=by('alert')
const picture=id=>by(id).content.cloneNode(true)
const fg=()=>document.visibilityState==='visible'
let safe,exists=false,session,epoch=0,step=0,locked=true,running=false,screen
let shown,item,letter='',target,grant,channel,data,timer,watcher,retry,banner
let signals='offline',sequence=0,handled=0,wasConnected=false,lastSync=0
// Background signals, status checks, clipboard responses and info banners
// are not operator activity. Use elapsed time even if wall time moves back.
let activity=Date.now(),elapsed=performance.now()
const idle=()=>Math.max(Date.now()-activity,performance.now()-elapsed)>=600000
const touch=()=>{activity=Date.now();elapsed=performance.now()}
let snapshots=new Map(),hints=new Map(),draft='',incoming=new Map()
const live=()=>session?.valid()===true
const node=(tag,cls,...kids)=>{
 const a=document.createElement(tag)
 if(cls)a.className=cls
 for(const k of kids)if(k!==null&&k!==undefined&&k!==false)a.append(k)
 return a
}
const div=(cls,...kids)=>node('div',cls,...kids)
const title=text=>node('h1','',text)
const subtitle=text=>node('h2','',text)
const prose=text=>node('p','',text)
const note=text=>node('p','note',text)
const rule=()=>div('divider')
const bar=(...xs)=>div('bar',...xs)
const actions=(...xs)=>div('actions',...xs)
const chip=(text,cls='')=>node('span','chip '+cls,text)
const timeLeft=until=>{
 const elem=node('time','clock')
 elem.dataset.until=until
 updateTimer(elem)
 return elem
}
function updateTimer(elem){
 const n=Math.max(0,Number(elem.dataset.until)-time())
 elem.textContent=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
}
function toast(message){
 if(!alert.hidden)return
 clearTimeout(banner)
 notice.textContent=message
 banner=setTimeout(()=>{notice.textContent=''},3800)
}
function dismiss(){alert.hidden=true;alert.replaceChildren()}
function fail(error){
 clearTimeout(banner);notice.textContent=''
 dismiss()
 const close=node('button','',t('关闭','OK'))
 close.type='button'
 close.onclick=dismiss
 alert.append(node('span','',explain(error)),close)
 alert.hidden=false
}
const showBusy=flag=>{
 document.body.classList.toggle('busy',flag)
 desk.setAttribute('aria-busy',String(flag))
 by('language').disabled=flag
}
async function run(fn){
 if(running){toast(t('正在处理上一项，请稍候再试。','Finishing the previous step. Try again shortly.'));return}
 if(!locked&&idle()){lock();return}
 dismiss()
 const e=epoch
 clearTimeout(banner);notice.textContent=''
 running=true
 showBusy(true)
 try{await fn()}
 catch(err){
  if(e===epoch)fail(err)
 }finally{
  if(e===epoch){
   running=false
   showBusy(false)
   schedule()
  }
 }
}
const btn=(name,style,fn,id)=>{
 const b=node('button',style,name)
 b.type='button'
 if(id)b.id=id
 b.onclick=()=>{if(b.isConnected)run(fn)}
 return b
}
const go=(text,fn,id)=>{
 const b=btn(text,'go',fn,id);b.append(picture('arrow'));return b
}
const minor=(text,fn,id)=>btn(text,'minor',fn,id)
const alt=(text,fn,id)=>btn(text,'alt',fn,id)
const back=(text,fn)=>btn(text,'back',fn,'back')
const backHome=()=>back(t('通讯录','Contacts'),home)
function line(id,label,hint=''){
 const el=node('label','',label)
 el.htmlFor=id
 return div('line',el,hint?node('span','',hint):null)
}
function input(id,placeholder='',type='text'){
 const field=node('input')
 Object.assign(field,{type,id,placeholder,spellcheck:false,autocapitalize:'off',autocomplete:'off'})
 field.setAttribute('autocorrect','off')
 field.setAttribute('translate','no')
 return field
}
function onEnter(el,fn){
 el.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();run(fn)}
 }
}
function pasteBox(el){
 const paste=btn(t('粘贴','Paste'),'',async()=>{
  let x
  try{x=await navigator.clipboard.readText()}catch{need(false,'clipboard')}
  if(!el.isConnected)return
  need(x.length<256,el.id==='invite'?'locator':'mismatch')
  el.value=x.trim()
  el.dispatchEvent(new Event('input'))
  el.focus()
 },el.id+'-paste')
 return div('field',el,paste)
}
function copy(value,id){
 return minor(t('复制','Copy'),async()=>{
  const e=epoch
  try{await navigator.clipboard.writeText(value)}catch{need(false,'clipboard')}
  if(e===epoch)toast(t('已复制，请只发给对方。','Copied. Share only with your contact.'))
 },id)
}
function code(value,id){
 const c=node('code','code',value)
 c.id=id
 c.setAttribute('translate','no')
 return c
}
function more(label,...nodes){return node('details','',node('summary','',label),...nodes)}
function address(addr,id='peer-address'){
 return more(id==='my-address'?t('本机 Summit 地址','My Summit address'):t('对方的 Link 地址','Their Link address'),code(addr,id),copy(addr,id+'-copy'))
}
function privatePart(name,value,id){
 return div('piece',bar(node('strong','',name),copy(value,id+'-copy')),code(value,id))
}
function save(text,kind){
 const url=URL.createObjectURL(new Blob([text],{type:'application/json'}))
 const a=node('a')
 a.href=url
 a.download='agent-link-'+kind+'-'+Date.now()+'.json'
 document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),12000)
}
function report(text,kind){
 const label=kind==='meet'?t('下载互加凭证','Save contact receipt'):kind==='revoke'?t('下载撤销凭证','Save revocation receipt'):
  kind.startsWith('read-')?t('下载签读凭证','Save read receipt'):t('下载投递凭证','Save delivery receipt')
 return minor(label,()=>{
  need(live(),'closed')
  save(text,kind)
 },'save-'+kind)
}
function link(text){
 const a=node('a','',text)
 a.href=pins.link.url+'/#meet'
 a.rel='noopener noreferrer'
 a.target='_blank'
 return a
}
function help(){
 const heading=subtitle(t('两个地址，分别确认','Two addresses, two decisions'))
 heading.id='subject'
 const dismissHelp=node('button','', '×')
 dismissHelp.type='button'
 dismissHelp.setAttribute('aria-label',t('关闭帮助','Close help'))
 dismissHelp.onclick=()=>guide.close()
 guide.replaceChildren(div('guideHead',heading,dismissHelp),
  node('h3','',t('我在哪一侧？','Which side am I on?')),
  prose(t('这里是 Summit。对方使用 Link。收到 ALM1.link. 就在本页预览。收到 ALM1.summit. 请到 Link 使用。邀请从签发开始计时，10 分钟内有效。','You’re on Summit. Open ALM1.link. here. Open ALM1.summit. on Link. The ten minutes start when the invitation is issued.')),
  link(t('在新窗口打开 Link','Open Link in a new tab')),
  node('h3','',t('哪些信息可见？','What is visible?')),
  prose(t('预览时中继会收到邀请标识和网络请求。加入或发起时，对方会收到你的公开地址。请通过另一个可信渠道，分别交换双方的完整核对码。只粘贴邀请或核对码，绝不发送口令或私钥。','Preview sends the invitation reference to a relay. Joining or inviting reveals your public address to your contact. Exchange the two full codes over a separate trusted channel. Never share a passphrase or private key.')),
  node('h3','',t('双方都要允许文字','Both sides allow text')),
  prose(t('成为联系人不会开启消息。双方授权后可收发加密文字。页面打开、解锁且位于前台时刷新当前对话。点击确认才签署已读。这里没有模型调用或任务执行入口。','Contacts start without access. Both sides must grant text. Live updates apply to the open, unlocked conversation in the foreground. Only an explicit action signs a read. This page has no model or task controls.')),
  node('h3','',t('换设备和锁定','Device and lock')),
  prose(t('密钥仅保存在本浏览器。口令不会上传。清理站点数据、忘记口令或结束无痕会话会失去此身份。10 分钟无操作自动锁定。锁定不会撤销中继上的授权。','This identity stays in this browser. Losing the passphrase, clearing site data or ending a private session loses it. Summit locks after ten idle minutes. Locking leaves relay grants in place.')),
  btn(t('返回','Close'),'go',()=>{}))
 guide.lastChild.onclick=()=>guide.close()
 guide.showModal()
}
function labels(){
 document.documentElement.lang=zh?'zh-CN':'en'
 by('side').textContent=t('本机 · Summit','Local · Summit')
 by('help').textContent=t('帮助','Help')
 by('language').textContent=t('EN','中文')
 by('lock').textContent=t('锁定','Lock')
 by('lock').hidden=!live()
 document.querySelector('article').classList.toggle('unlocked',live())
}
function paint(cls,...kids){
 labels()
 const change=screen!==cls
 screen=cls
 desk.className=cls==='cover'||cls==='thread'?cls:'stage '+cls
 desk.replaceChildren(...kids.filter(k=>k!==null&&k!==undefined&&k!==false))
 document.title='Summit · Agent Link'
 if(change){desk.focus({preventScroll:true});window.scrollTo(0,0)}
}
function select(next){
 step++
 clearTimeout(retry)
 if(next!=='thread'){
  watcher?.();watcher=null;wasConnected=false;introProof=cutProof=null
  draft='';target=grant=channel=data=null
  snapshots.clear();hints.clear();incoming.clear()
  sequence=handled=lastSync=0
 }
 const e=epoch,k=step
 return ()=>epoch===e&&step===k
}
function welcome(){
 if(!exists||live())return cover()
 select('welcome')
 paint('welcome',chip(t('本机已锁定','Device locked')),
  title(t('回到 Summit','Welcome back')),
  prose(t('解锁后继续核对邀请或打开已有会话。','Unlock to resume an invitation or open a conversation.')),
  go(t('解锁本机身份','Unlock this device'),()=>unlock('home'),'open'),
  alt(t('先预览新的 Link 邀请','Preview a Link invite first'),cover,'new-invite'),
  rule(),note(t('口令只用于本机解锁。此前发出的授权仍按原定时间到期。','Your passphrase stays here. Existing grants keep their original expiry.')))
}
function cover(){
 select('cover')
 shown=null
 const el=input('invite','ALM1.link.…')
 el.value=letter
 el.oninput=()=>{letter=el.value}
 async function inspect(){
  const active=select('preview')
  const result=await preview(el.value.trim(),pins)
  if(!active())return
  shown=result
  previewCard()
 }
 onEnter(el,inspect)
 paint('cover',picture('letter'),div('fields',
  title(t('打开 Agent 邀请','Open an Agent invite')),
  node('p','lead',t('粘贴对方私下发来的邀请，先核对地址。\n预览时，不会向对方发送你的地址。','Check their address with a private invite. Your address stays hidden.')),
  line('invite',t('对方的 Link 邀请','Their Link invite'),t('发出后 10 分钟有效','10 min from issue')),
  pasteBox(el),
  go(t('预览邀请','Preview invitation'),inspect,'preview'),
  alt(t('我想发起邀请','Send my own invitation'),()=>{letter='';intent('offer')},'offer'),
  live()?alt(t('返回通讯录','Back to contacts'),home,'book'):exists?alt(t('解锁本机身份','Unlock this device'),()=>unlock('home'),'open'):null,
  node('footer','',picture('padlock'),t('成为联系人后，收发文字仍需双方授权。','Text needs permission on both sides.'))))
}
function previewCard(){
 paint('preview',
  back(t('更换邀请','Change invitation'),cover),
  chip(t('已验签 · 尚未加入','Signature verified · Not joined')),
  title(t('先核对对方的地址','Check the sender')),
  prose(t('签名来自下方地址。请和你认识的对方核对指纹，再决定是否加入。','The address below signed this invitation. Check its fingerprint with the person you expect.')),
  div('ticket',bar('Link',timeLeft(shown.until)),privatePart(t('对方的指纹','Their fingerprint'),shown.fingerprint,'preview-fingerprint'),
   address(shown.address)),
  note(t('下一步在本机准备 Summit 身份。点击加入后，对方才会收到你的公开地址。','Prepare your Summit identity on this device. Your public address is shared only when you choose Join.')),
  go(live()?t('准备加入','Review before joining'):exists?t('解锁本机身份','Unlock this device'):t('创建本机身份','Create a local identity'),()=>intent('join'),'prepare'),
  alt(t('放弃邀请','Leave invitation'),()=>{letter='';if(live())return home();cover()},'leave'))
}
function intent(mode){
 need(mode!=='join'||shown?.until>time(),'expired')
 if(live())return prepare(mode)
 unlock(mode)
}
let unlockMode
function unlock(mode){
 unlockMode=mode
 const current=select('unlock'),create=!exists
 const pass=input('pass','', 'password')
 pass.autocomplete=create?'new-password':'current-password'
 const confirmation=input('confirm','','password')
 confirmation.autocomplete='new-password'
 const submit=async()=>{
  const password=pass.value,confirm=confirmation.value,e=epoch
  pass.value=confirmation.value=''
  let s
  try{
   s=await safe.open({create,password,confirm},()=>e===epoch&&!idle())
  }catch(err){
   if(e===epoch&&err.kind==='raced'){exists=await safe.exists();if(current())unlock(mode)}
   if(current())pass.focus()
   throw err
  }
  if(!current()){s.close();return}
  session=s
  locked=false
  exists=true
  labels()
  if(mode==='home')return home()
  const pending=await s.meet.status()
  if(current()){
   if(pending.item){await home();toast(t('请先处理上次邀请。','Finish your previous invitation first.'));return}
   prepare(mode)
  }
 }
 onEnter(pass,()=>create?confirmation.focus():submit())
 onEnter(confirmation,submit)
 paint('unlock',back(t('返回','Back'),mode==='join'?previewCard:mode==='home'?welcome:cover),
  chip(t('仅保存在本机','Stored on this device')),
  title(create?t('创建 Summit 身份','Create a Summit identity'):t('解锁 Summit','Unlock Summit')),
  prose(create?t('在本浏览器生成签名密钥和加密密钥。选择专用的长口令保护它们。','Create signing and encryption keys for this browser. Protect them with a unique passphrase.'):t('输入本机口令，打开联系人和未完成的会话。','Enter your local passphrase to open contacts and resume a conversation.')),
  line('pass',t('本机口令','Local passphrase'),create?t('至少 12 个字符','12 characters or more'):''),
  div('field',pass),
  create?line('confirm',t('再次输入口令','Repeat passphrase')):null,
  create?div('field',confirmation):null,
  create?div('callout',t('口令不会上传，忘记后无法找回。在无痕窗口退出或清理站点数据会失去身份。','The passphrase stays here and cannot be reset. Closing private browsing or clearing site data loses this identity.')):null,
  go(create?t('在本机创建','Create on this device'):t('解锁','Unlock'),submit,'unlock'),
  note(t('10 分钟无操作将自动锁定。锁定不影响已发出的授权。','Locks after ten idle minutes. Current grants remain in effect.')))
}
function prepare(mode){
 const guest=mode==='join',current=select('consent')
 const el=input('label',t('例如 林间 或 atlas','e.g. atlas'))
 const agree=input('agree','','checkbox')
 const submit=async()=>{
  need(agree.checked,'consent')
  const name=el.value.trim()
  need(name&&name.length<=24,'label')
  const active=()=>current()&&fg()&&agree.checked&&el.value.trim()===name
  await changeMeet(()=>guest?join(session.meet,shown,name,active):session.meet.invite(name,active),current)
 }
 const detail=guest?div('ticket',bar('Link',timeLeft(shown.until)),
  privatePart(t('对方的指纹','Their fingerprint'),shown.fingerprint,'join-fingerprint'),address(shown.address)):null
 paint('choice',back(t('返回','Back'),guest?previewCard:home),
  title(guest?t('加入这份邀请','Join this invitation'):t('邀请 Link 联系人','Invite a Link contact')),
  prose(guest?t('加入后，请在另一条可信渠道交换核对码。双方分别确认后才会存入通讯录。','After joining, exchange codes over a separate trusted channel. Both sides must confirm to save the contact.'):t('对方在 Link 打开你的邀请。10 分钟内，持有邀请的人可以预览你的公开地址。请私下发送。','Your contact opens the invitation on Link. For ten minutes, anyone with the invitation can preview your public address. Send it privately.')),
  detail,
  line('label',t('给对方的备注','Contact name'),t('仅本机可见','Local only')),
  div('field',el),note(t('使用小写字母或汉字开头，最长 24 个字符。','Start with a lowercase letter or Chinese character. Up to 24 characters.')),
  address(session.src,'my-address'),
  node('label','switch',agree,t('我愿意分享本机公开地址。此操作不开放文字、任务或推理权限。','Share my public address. This grants no messaging, task or model access.')),
  go(guest?t('加入并核对','Join and verify'):t('创建 10 分钟邀请','Create 10-minute invite'),submit,'commit'))
}
async function changeMeet(task,current){
 let result
 try{result=await task()}
 catch(err){
  if(current()&&live()){
   const state=await session.meet.status()
   if(current()&&state.item?.pending)meeting(state.item)
  }
  throw err
 }
 if(!current()||!live())return
 shown=null;letter=''
 if(result?.pin){
  item=null
  await conversation(result.pin,true)
 }else if(!result||result.cancelled){
  item=null
  await home()
  if(live())toast(result?t('邀请已取消。','Invitation cancelled.'):t('本机已放弃等待。','Local wait removed.'))
 }else meeting(result)
}
function ask(head,body,label,fn,style='danger'){
 const h=subtitle(head)
 h.id='subject'
 const stop=node('button','soft',t('返回','Back'))
 const yes=node('button',style,label)
 const current=step
 stop.type=yes.type='button'
 stop.onclick=()=>guide.close()
 yes.onclick=()=>{guide.close();if(step===current)run(fn)}
 guide.replaceChildren(h,prose(body),actions(stop,yes))
 guide.showModal()
}
function meeting(view){
 const current=select('verify')
 item=view
 const ready=()=>current()&&fg()
 const {label,invitation,address:addr,role,myCode,confirmed,otherConfirmed,revision,pending,until}=view
 const host=role==='host'
 const operate=fn=>changeMeet(()=>fn(ready),current)
 const refresh=()=>operate(r=>session.meet.resume(revision,r))
 const cancel=()=>ask(t('取消这份邀请？','Cancel this invitation?'),
  t('本次核对将停止。已有联系人和授权保持不变。','This stops the current check. Existing contacts and grants stay in place.'),
  t('取消邀请','Cancel invite'),()=>operate(r=>session.meet.cancel(revision,r)))
 const discard=()=>ask(t('只清除本机等待？','Stop waiting on this device?'),
  t('远端请求可能已到达。清除后本机不能继续这次核对，也不会替你在中继上取消。','The relay may have received the request. You cannot resume this check locally. This does not cancel at the relay.'),
  t('清除本机等待','Stop waiting'),()=>operate(r=>session.meet.discard(revision,r)))
 const pair=!!addr&&!!myCode
 const intro=pair?t('交换核对码','Exchange codes'):host?t('发给 '+label,'Send to '+label):t('等待中继确认','Check the invitation')
 const words=pending?t('上次未收到完整回复。请查询原邀请，避免重新发起。','The last reply is incomplete. Check this invitation before doing anything else.'):
  pair?confirmed?t('你已确认。请让对方在 Link 确认，再查询状态。','You confirmed. Ask them to confirm in Link, then check status.'):
  t('通过另一条可信渠道发送你的核对码，再粘贴对方的完整核对码。双方的码不同。','Send your code over a separate trusted channel. Paste their full code here. Each side has a different code.'):
  t('请私下发送这份邀请。对方在 Link 加入后，回来查询状态。','Send this invitation privately. Check status after your contact joins on Link.')
 const peer=input('their-code',t('对方的 64 位核对码','Their 64-character code'))
 const confirm=()=>{
  const value=peer.value.trim()
  return operate(r=>session.meet.confirm(revision,value,()=>r()&&peer.value.trim()===value))
 }
 onEnter(peer,confirm)
 paint('verify',backHome(),
  bar(chip(t(host?'你发起 · Summit':'你加入 · Summit',host?'You invited · Summit':'You joined · Summit')),timeLeft(until)),
  title(pending?t('查询上次操作','Check the last action'):intro),prose(words),
  invitation?div('ticket',bar('Summit → Link','10 MIN'),privatePart(t('私下邀请','Private invitation'),invitation,'invitation'),
   div('piece',link(t('对方打开的 Link 页面','Link page for your contact')))):null,
  pair?div('ticket',bar(label,chip(pending?t('待查询','Check needed'):otherConfirmed?t('对方已确认','They confirmed'):t('等待对方确认','Awaiting them'),otherConfirmed?'good':'warm')),
   privatePart(t('我的核对码','My code'),myCode,'my-code'),address(addr)):null,
  pair&&!pending&&!confirmed?div('fields',
   line('their-code',t('对方的核对码','Their code'),'Link'),pasteBox(peer),
   go(t('我已核对，确认联系','Confirm this contact'),confirm,'trust'),
   note(t('双方都确认后才会保存。文字权限另行开启。','Saved only after both sides confirm. Text requires separate permission.'))):null,
  pair&&!pending&&!confirmed?alt(t('查询状态','Check status'),refresh,'resume'):
   go(t('查询状态','Check status'),refresh,'resume'),
  bar(btn(t('取消邀请','Cancel invite'),'link warn',cancel,'cancel-invite'),
   node('small','muted',t('还可查询 '+(48-view.reads)+' 次',(48-view.reads)+' checks left'))),
  pending?minor(t('放弃本机等待','Clear local wait'),discard,'discard'):null)
}
function person(pin,open){
 const who=div('',open?node('b','',pin.label):title(pin.label),
  node('small','','Link · '+pin.fingerprint.slice(0,12)))
 const first=pin.label[0].toUpperCase()
 const avatar=node('span','avatar',first)
 avatar.setAttribute('aria-hidden','true')
 if(!open)return div('person',avatar,who)
 const button=btn(avatar,'person',open)
 button.append(who)
 return button
}
async function home(){
 if(!live())return cover()
 const current=select('book')
 shown=null;letter=''
 const state=await session.meet.status()
 const users=await session.book.list()
 if(!current())return
 item=state.item
 const list=div('people')
 for(const pin of users)list.append(person(pin,()=>conversation(pin)))
 const resume=async()=>{
  const state=await session.meet.status()
  if(!current())return
  if(state.item)return meeting(state.item)
  await home();toast(t('上次邀请已结束。','The invitation has ended.'))
 }
 paint('book',bar(title(t('通讯录','Contacts')),chip('Summit')),
  address(session.src,'my-address'),
  item?div('ticket',bar(item.label,timeLeft(item.until)),
    div('piece',btn(t('继续上次核对','Resume verification'),'soft',resume,'continue'))):null,
  users.length?list:item?null:prose(t('还没有联系人。通过私下邀请和 Link 用户交换核对码。','No contacts yet. Use a private invitation to exchange codes with someone on Link.')),
  item?null:div('',go(t('打开 Link 邀请','Open a Link invite'),cover,'receive'),
   alt(t('我想发起邀请','Send an invitation'),()=>intent('offer'),'offer')),
  rule(),note(t('身份和备注只保存在本浏览器。锁定后需口令解锁。','This browser holds your identity and contact names. Unlock with your passphrase.')))
 if(state.expired)toast(t('之前的邀请已过期。','Your last invitation expired.'))
}
let introProof,cutProof,justMet=false,checkFailed=false,roomActive=()=>false
function emptyRoom(){
 snapshots.clear()
 hints.clear()
 incoming.clear()
 data=null
 draft=''
}
async function conversation(pin,newly=false){
 select('book')
 const active=select('thread')
 roomActive=()=>active()&&live()
 target=pin
 cutProof=introProof=null
 justMet=newly
 checkFailed=false
 signals=navigator.onLine?'dialing':'offline'
 channel=await mailbox(session,pin,()=>active()&&fg())
 introProof=await session.meet.receipt(pin,active)
 if(!active())return
 drawThread()
 await refresh(false)
}
function listen(){
 if(watcher||!live()||!textOnly(grant))return
 wasConnected=false
 watcher=session.listen({
  onState:value=>{
   signals=value
   const label=by('signal')
   if(label)label.textContent=connectionLabel()
  },
  onHint:reason=>{
   if(reason==='sync'||wasConnected){sequence++;schedule()}
   wasConnected=true
  }
 })
}
function connectionLabel(){
 return ({offline:t('离线','Offline'),dialing:t('正在连接','Connecting'),waiting:t('等待重连','Reconnecting'),connected:t('实时连接','Live updates')})[signals]
}
function schedule(){
 clearTimeout(retry)
 if(!roomActive()||!fg()||guide.open||!navigator.onLine||running||handled>=sequence)return
 retry=setTimeout(()=>{
  if(!roomActive()||!fg()||guide.open||!navigator.onLine||running)return
  run(()=>refresh(true))
 },Math.max(450,2600+lastSync-Date.now()))
}
async function refresh(auto=false){
 if(!roomActive())return
 const current=roomActive
 handled=sequence
 try{
  need(navigator.onLine,'offline')
  const access=await channel.access()
  if(!current())return
  if(!equalGrant(grant,access)){emptyRoom();cutProof=null}
  grant=access
  if(textOnly(grant)){
   const next=await channel.load(grant)
   if(!current())return
   const latest=next.outgoing.find(r=>cancellable(r.value,time()))
   if(latest&&!next.pending&&(auto||!snapshots.has(latest.id)||lastSync===0)){
    const check=await channel.status(grant,latest)
    if(!current())return
    snapshots.set(latest.id,check)
    latest.value=check.value
   }
   data=next
   for(const x of data.inbox)incoming.set(x.id,x)
   for(const [id] of incoming){
    if(!data.inbox.some(x=>x.id===id)&&!data.reads.some(x=>x.id===id))incoming.delete(id)
   }
   listen()
  }else{
   watcher?.();watcher=null
   emptyRoom()
  }
  checkFailed=false
  lastSync=Date.now()
  drawThread(auto)
 }catch(error){
  if(current()){
   checkFailed=true
   lastSync=Date.now()
   if(!textOnly(grant)||['stale','missing','changed'].includes(error?.kind))emptyRoom()
   drawThread(auto)
  }
  throw error
 }
}
async function action(fn){
 const current=roomActive
 need(current()&&fg(),'closed')
 let failure
 try{await fn()}catch(e){failure=e}
 if(current()&&fg())try{await refresh(false)}catch(e){failure??=e}
 if(failure)throw failure
}
function changePermission(seconds){
 const prior=grant
 return action(async()=>{
  let file
  const next=await channel.change(prior,seconds,text=>{file=text})
  if(!roomActive())return
  emptyRoom()
  grant=next;cutProof=file;justMet=false
  if(!seconds){
   watcher?.();watcher=null
   toast(t('本机已撤销。对方有独立的权限设置。','This side revoked. Your contact controls their side.'))
  }else toast(t('本机已允许文字，仍需对方授权。','Allowed here. They must also allow text.'))
 })
}
function revoke(){
 ask(t('撤销文字授权？','Revoke text access?'),
  t('此设备将停止收发，当前授权下的本机消息记录将清除。需要留存的凭证请先下载。联系人仍保留。','This stops local messaging and clears the local message record for this grant. Save any receipts you need first. The contact stays.'),
  t('确认撤销','Revoke now'),()=>changePermission(0))
}
function remove(){
 ask(t('移除联系人？','Remove contact?'),
  t('此备注和地址会在本机停用。相同地址不能通过旧邀请或新邀请再次加入。','This retires the name and address locally. You cannot add this address again by invitation.'),
  t('确认移除','Remove'),async()=>{
   await channel.forget()
   if(roomActive())await home()
  })
}
function contactInfo(){
 const info=more(t('地址与凭证','Addresses and receipts'),
  privatePart(t('对方的指纹','Their fingerprint'),target.fingerprint,'contact-fingerprint'),
  address(target.address),address(session.src,'my-address'))
 if(introProof&&introProof.until>time()){
  info.append(note(t('本机保留互加凭证 24 小时。文件含双方地址及签名，请私下保存。','This device keeps the introduction receipt for 24 hours. Save the signed addresses privately.')),
   more(t('找回我的核对码','My comparison code'),note(t('请通过另一条可信渠道核对。不要在公开评论中分享。','Compare over a separate trusted channel. Keep codes out of public comments.')),
    privatePart(t('我的核对码','My code'),introProof.myCode,'saved-comparison')),
   report(introProof.record,'meet'))
 }
 if(grant&&(!grant.mask||grant.until<=time()))info.append(actions(btn(t('移除联系人','Remove contact'),'link warn',remove,'remove')))
 return info
}
function permissions(){
 const g=grant
 const allow=seconds=>ask(t('仅允许加密文字？','Allow encrypted text only?'),
  t('仅与 '+target.label+' 收发文字，有效期 '+seconds/60+' 分钟。对方仍须单独授权。不允许任务、工具或模型调用。','Exchange text only with '+target.label+' for '+seconds/60+' minutes. They also have to grant access. No tasks, tools or models.'),
  t('允许 '+seconds/60+' 分钟','Allow '+seconds/60+' min'),()=>changePermission(seconds),'go')
 if(g&&textOnly(g)){
  const signal=node('small','muted',connectionLabel())
  signal.id='signal'
  return div('permissions',
   bar(chip(t('本机文字至 ','Text until ')+timeLabel(g.until),'good'),
    signal,btn(t('撤销','Revoke'),'link warn',revoke,'revoke')),
   note(t('双方分别授权。点击“确认已读”才会发出回执。','Both sides grant separately. Click Sign as read to send a receipt.')))
 }
 if(g?.mask&&g.until>time())return div('callout',t('当前授权包含其他权限。此页面只支持文字，请先处理原授权。','This grant contains other permissions. Review the existing grant before using this text-only page.'))
 if(!g)return note(checkFailed?t('请检查网络并刷新授权。','Check your connection and refresh.'):t('正在核验授权…','Checking permissions…'))
 return div('consent',
  chip(cutProof?t('本机已撤销','Revoked here'):justMet?t('已互相确认','Both confirmed'):t('本机未授权','No local access'),cutProof?'warm':'good'),
  subtitle(t('要和 '+target.label+' 互发文字吗？','Exchange text with '+target.label+'?')),
  prose(t('双方都允许后才能通信。仅限加密文字，授权到期自动停止。不会启动任务或模型。','Both contacts must allow encrypted text. Permission expires automatically. Tasks and models stay off.')),
  btn(t('允许 15 分钟','Allow 15 minutes'),'go',()=>allow(900),'allow15'),
  alt(t('允许 1 小时','Allow 1 hour'),()=>allow(3600),'allow60'))
}
function stateLabel(state){
 return ({read:t('对方已签读','Read signed'),delivered:t('已送达中继','Inbox delivered'),
  queued:t('排队中','Queued'),cancelled:t('已取消','Cancelled'),expired:t('已到期','Expired'),
  revoked:t('已撤销','Revoked'),failed:t('投递失败','Failed')})[state]
}
function outgoing(row){
 const v=row.value,until=v.expires
 const current=snapshots.get(row.id)
 const verify=()=>action(async()=>{
  const value=await channel.status(grant,row)
  if(roomActive())snapshots.set(row.id,value)
 })
 function cancel(){
  ask(t('尝试取消投递？','Attempt cancellation?'),
   t('如果中继已经收到签读，取消将停止。对方可能已看到消息。','A signed read will prevent cancellation. Your contact may already have seen the text.'),
   t('取消这条消息','Cancel message'),()=>action(async()=>{
    const change=await channel.cancel(grant,row)
    if(roomActive())snapshots.set(row.id,change)
   }))
 }
 const meta=div('meta',node('time','',timeLabel(row.at)),node('span','',stateLabel(v.state)),node('span','',v.signatures+' '+t('个签名','signatures')))
 const moreInfo=more(t('查看送达凭证','Delivery details'),
  note(t('原消息编号','Message ID')),code(row.id,'out-'+row.id),
  note(t('最迟有效至 ','Valid until ')+timeLabel(until,true)+t('。凭证不代表 AI 已执行任务。','. No claim of AI execution.')),
  actions(minor(t('查询原编号','Check ID'),verify),cancellable(v,time())?minor(t('取消投递','Cancel delivery'),cancel):null))
 if(current?.value.code===v.code){
  if(v.state==='read')moreInfo.append(
   note(t('私下比对这个发件码，确认双方凭证来自同一次签读。','Compare this sender code privately to check the same signed read on both sides.')),
   privatePart(t('发件码','Sender code'),v.code,'sender-code-'+row.id))
  moreInfo.append(report(current.file,'sent-'+row.id.slice(0,8)))
 }
 const text=row.text?div('body',row.text):note(t('已找回投递记录，未保存正文。','Delivery recovered. Body unavailable.'))
 const group=div('bubble self',text,meta,moreInfo)
 group.dataset.state=v.state
 return group
}
function inbound(m,previous){
 const id=m?.id??previous.id
 const current=hints.get(id)
 const canSign=!!m&&(!previous||(current?.match==='pending'&&previous.attempts.length<3))
 const sign=()=>action(async()=>{
  const value=await channel.acknowledge(grant,m,previous)
  if(roomActive())hints.set(id,value)
 })
 const inspect=repair=>action(async()=>{
  const value=await channel.inspect(grant,previous,repair)
  if(roomActive())hints.set(id,value)
 })
 const secure=()=>ask(t('补记原回执？','Repair the original read?'),
  t('仅回查并补记已有签名，不签发新的已读。','Check and restore the existing signature without sending a new read.'),
  t('补记','Repair'),()=>inspect(true),'go')
 const state=current?.file?t('双方中继已核验','Both relays verified'):
  previous?.state==='confirmed'?t('已签读','Read signed'):
  current?.match==='different'?t('另一个签名','Different signature'):
  previous?t('待核对原回执','Check original read'):t('尚未签读','Not signed as read')
 const payload=m||incoming.get(id)
 const text=payload?div('body',payload.text):note(t('本机保留已读记录，未保存正文。','Read record restored. Received body was not stored.'))
 const group=div('bubble',text,div('meta',node('time','',timeLabel(payload?.at??previous.saved)),node('span','',state)),
  actions(canSign?minor(previous?t('再次签读','Retry read'):t('确认已读','Sign as read'),sign):null,
   previous&&!current?.file?minor(t('核对原回执','Check read'),()=>inspect(false)):null,
   current?.match==='confirmed'&&!current.recorded?minor(t('补记原回执','Repair receipt'),secure):null,
   previous&&current?.file?report(current.file,'read-'+id.slice(0,8)):null))
 group.dataset.read=previous?.state||'unread'
 return group
}
function recovery(){
 const r=data.pending
 const check=()=>action(async()=>{
  const proof=await channel.recover(grant,r)
  if(!roomActive())return
  snapshots.set(r.id,proof)
  if(r.op==='send')draft=''
 })
 return div('callout',node('strong','',r.op==='send'?t('这次发送尚未确认','Send unconfirmed'):t('取消结果未知','Cancellation unconfirmed')),
  note(t('只查询原编号，不会重新发送。若无可核验回执，请等待权限到期或撤销。','This checks only the original ID. If no proof is available, revoke or wait for expiry.')),
  code(r.id,'pending-id'),btn(t('查询原编号','Check original ID'),'soft',check,'check-pending'))
}
function compose(){
 const el=node('textarea')
 el.id='message'
 el.value=draft
 el.placeholder=t('写一条加密文字…','Write an encrypted message…')
 el.setAttribute('aria-label',t('消息正文','Message'))
 el.setAttribute('autocomplete','off')
 el.spellcheck=false
 el.rows=2
 el.oninput=()=>{draft=el.value}
 const send=()=>action(async()=>{
  const text=el.value
  const sent=await channel.send(grant,text)
  if(!roomActive())return
  snapshots.set(sent.value.id,sent)
  if(draft===text)draft=''
 })
 el.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&(e.metaKey||e.ctrlKey)){e.preventDefault();run(send)}
 }
 return div('compose',div('row',el,btn(t('发送','Send'),'go',send,'send')),
  note(t('本次授权内，最近 24 条发件在本机加密保存。收件正文锁定后清除。','Up to 24 verified sends stay encrypted here during this grant. Locking clears received text.')))
}
function messages(){
 const rows=[]
 for(const m of data.outgoing)rows.push({at:m.at,el:outgoing(m)})
 for(const m of data.inbox)rows.push({at:m.at,el:inbound(m,data.reads.find(r=>r.id===m.id))})
 for(const row of data.reads){
  if(!data.inbox.some(m=>m.id===row.id))rows.push({at:incoming.get(row.id)?.at??row.saved,el:inbound(null,row)})
 }
 rows.sort((a,b)=>a.at-b.at)
 const feed=div('feed',...rows.map(row=>row.el))
 if(!rows.length)feed.append(div('empty',t('还没有文字。请确认对方也已允许。','No messages yet. Check that your contact also allowed text.')))
 return div('traffic',feed,data.pending?recovery():compose())
}
function exchangeWithContact(){
 const active=roomActive,pin=target,actor=session
 need(active()&&fg()&&actor&&pin,'closed')
 return pairPage({pin,home:'summit',zh,ready:()=>active()&&actor===session&&target===pin,
  connect:(valid,signal)=>actor.pair(pin,valid,signal)})
}
function drawThread(soft=false){
 if(!roomActive())return
 const was=by('message')
 const caret=was&&was===document.activeElement?[was.selectionStart,was.selectionEnd]:null
 const y=scrollY,tail=document.documentElement.scrollHeight-innerHeight-y
 const open=Array.from(document.querySelectorAll('details[open]'),el=>el.querySelector('code')?.id)
 const check=minor(t('刷新','Refresh'),()=>refresh(false),'synchronize')
 const liveWindow=textOnly(grant)&&data&&!checkFailed
 const count=liveWindow?data.inbox.filter(x=>!data.reads.some(r=>r.id===x.id)).length:0
 paint('thread',backHome(),bar(person(target),check),contactInfo(),
  checkFailed?div('callout',t('未能刷新。请检查网络并重新核验权限。','Could not refresh. Reconnect and check the current grant.')):null,
  cutProof?div('actions',report(cutProof,'revoke')):null,
  grant?.mask===0&&grant.rev>=2?btn(t('互寄通信凭证','Exchange receipts'),'soft',exchangeWithContact,'exchange-receipts'):null,
  permissions(),liveWindow?messages():null)
 if(count)document.title='('+count+') '+document.title
 for(const el of document.querySelectorAll('details')){
  if(open.includes(el.querySelector('code')?.id)&&el.querySelector('code'))el.open=true
 }
 if(caret&&by('message')){
  by('message').focus({preventScroll:true})
  by('message').setSelectionRange(...caret)
 }
 if(liveWindow&&(!soft||tail<80)&&!open.length)window.scrollTo(0,document.documentElement.scrollHeight)
 else if(soft)window.scrollTo(0,y)
}
function lock(){
 touch()
 epoch++;step++;running=false
 watcher?.();watcher=null
 session?.close();session=null
 clearTimeout(retry);clearTimeout(banner)
 session=shown=item=target=grant=channel=introProof=cutProof=null
 letter=notice.textContent=''
 emptyRoom();locked=true
 guide.close();guide.replaceChildren()
 dismiss()
 showBusy(false)
 welcome()

}
function tick(){
 if(idle()&&(!locked||by('pass')||by('invite')?.value||shown)){
  lock();return
 }
 for(const el of desk.querySelectorAll('[data-until]'))updateTimer(el)
 if(screen==='thread'&&live()){
  if(introProof&&introProof.until<=time()){introProof=null;drawThread(true)}
  if(grant?.mask&&grant.until<=time()&&data){
   emptyRoom()
   watcher?.();watcher=null
   drawThread()
   toast(t('文字授权已到期。','Text access expired.'))
  }
  if(fg()&&textOnly(grant)&&!running&&navigator.onLine&&Date.now()-lastSync>60000&&!checkFailed){
   sequence++
   if(!guide.open)run(()=>refresh(true))
  }
 }
 if(!running&&live()&&item&&item.until<=time()&&['verify','book'].includes(screen))run(home)
}
function boot(){
 need(location.href===pins.summit.url+'/join'&&self===top,'origin')
 need(isSecureContext&&globalThis.nacl&&crypto.subtle&&globalThis.indexedDB,'unsupported')
 safe=vault({pins})
 by('lock').onclick=lock
 by('help').onclick=help
 guide.onclose=schedule
 by('language').onclick=()=>run(()=>{
  toggle()
  if(screen==='cover')return cover()
  if(screen==='welcome')return welcome()
  if(screen==='preview')return previewCard()
  if(screen==='unlock')return unlock(unlockMode)
  if(screen==='verify')return meeting(item)
  if(screen==='choice')return prepare(shown?'join':'offer')
  if(screen==='thread')return drawThread(true)
  return home()
 })
 for(const event of ['pointerdown','keydown','input'])addEventListener(event,e=>{
  if(!e.isTrusted)return
  if((!locked||by('pass')||shown||letter)&&idle()){lock();return}
  touch()
 },{capture:true})
 addEventListener('pagehide',lock)
 addEventListener('online',()=>{sequence++;schedule()})
 addEventListener('offline',()=>{
  if(roomActive()){checkFailed=true;drawThread(true)}
 })
 document.addEventListener('visibilitychange',()=>{
  if(fg()){tick();sequence++;schedule()}
 })
 timer=setInterval(tick,1000)
 return safe.exists().then(flag=>{exists=flag;welcome()})
}
Promise.resolve().then(boot).catch(err=>{
 desk.replaceChildren(title('Summit'),prose(explain(err)),btn(t('重试','Retry'),'soft',()=>location.reload()))
})
