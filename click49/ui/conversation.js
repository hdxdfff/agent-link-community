import {draftShelf} from './draft.js'
import {view,paint} from './thread.js'
export function chat(api,user,friends,current,feed){
 if(document.querySelector('#room[open]'))return
 const {q,room}=view(user,friends,current)
 let timer,pushTimer,busy=false,rows=[],cursor=0,force=false,sending=false,locked=false
 const message=q('.compose textarea'),button=q('.compose button'),note=q('output')
 const opts=()=>({Card:current.card,Epoch:current.epoch,After:cursor})
 // Mounting a draft or a status line must not put the latest receipt
 // under the composer. Respect a reader who scrolled into earlier history.
 const timeline=q('.lines')
 function layout(change){
  const follow=timeline.scrollHeight-timeline.scrollTop-timeline.clientHeight<=4
  change()
  if(follow&&room.open)timeline.scrollTop=timeline.scrollHeight
 }
 const status=t=>layout(()=>{note.textContent=t})
 const baseline='密文保留 7 天，最多 100 条。好友已授权时，输入 @AI 和空格联系助手。'
 let drafting=false,pending=null,attempt='',checking=false,revision=0,recheckTimer,savedDraft=''
 const discard=document.createElement('button')
 discard.type='button';discard.textContent='放弃重试'
 const ordinary=button.textContent
 const possible=()=>pending?.retry&&pending.until>Date.now()/1000
 function fitMessage(){
  if(!room.open)return
  const style=getComputedStyle(message)
  const border=message.offsetHeight-message.clientHeight
  const padding=parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+border
  const line=parseFloat(style.lineHeight)||24
  const count=Math.max(2,Math.min(5,Math.floor((innerHeight*.29-padding)/line)))
  const previous=message.scrollTop
  message.style.height='50px'
  message.style.height=Math.max(50,Math.min(Math.ceil(padding+count*line),message.scrollHeight+border))+'px'
  message.scrollTop=previous
 }
 function controls(){
  button.disabled=locked||sending||checking||drafting
  button.textContent=checking?'核对中':pending?(possible()?'重试':'核对'):ordinary
  message.readOnly=locked||sending||checking||!!pending||drafting
  discard.disabled=locked||sending||checking
  if(!pending||locked)discard.remove()
  layout(()=>{drafts.refresh();fitMessage()})
 }
 function showPending(){
  clearTimeout(recheckTimer)
  if(!pending||locked||!room.open)return
  controls()
  if(possible()){
   status('尚未确认入队。重试只发原密文。')
   recheckTimer=setTimeout(showPending,Math.max(5,pending.until*1000-Date.now()+20))
  }else status(pending.text?'已过重试时间。可继续核对记录。':'设备授权已变，原消息不能重试。')
  note.append(' ',discard)
 }
 function release(){
  clearTimeout(recheckTimer)
  pending=null;attempt='';checking=false
  journal(false)
  message.value=savedDraft;savedDraft=''
  controls()
 }
 function reconcile(v){
  if(v.pending){
   if(!pending&&attempt!==v.pending.attempt)savedDraft=message.value
   const replace=!pending||pending.id!==v.pending.id
   pending=v.pending
   journal(true)
   checking=false;attempt=pending.attempt
   if(message.value!==(pending.text||''))message.value=pending.text||''
   showPending()
   if(replace)message.scrollTop=0
   return true
  }
  if(v.queued||v.recovered){
   if(v.queued||pending){drafts.retire();release()}
   else{checking=false;attempt='';controls()}
   status('已找到原消息，已入队。')
   return true
  }
  if(v.recorded){
   drafts.retire();release()
   status('曾收到入队编号，当前记录中未找到原消息。')
   return true
  }
  if(pending){
   release()
   status('本机待核对记录已清除。请检查聊天记录。')
   return true
  }
  if(checking){
   checking=false;attempt='';controls()
   status('没有待确认的发送。可以检查输入内容后重试。')
   return true
  }
  return false
 }
 discard.onclick=async()=>{
  if(!pending||locked||checking||sending)return
  if(!confirm('放弃重试并清除本机待核对记录和该次发送关联的草稿？这不会撤回中继可能已经收到的消息。'))return
  sending=true;revision++;controls()
  try{
   await api('dismissLine',{...opts(),ID:pending.id})
   drafts.retire()
   release()
   status('已清除本机记录。发送新消息前请核对历史。')
  }catch{checking=true;status('正在核对原消息…')}
  finally{sending=false;revision++;controls();if(checking)sync()}
 }
 const group=new AbortController()
 const listen=(el,kind,fn)=>el.addEventListener(kind,fn,{signal:group.signal})
 const sent={opened:new Set(),shown:new Set()}
 let viewTimer
 async function acknowledge(op,batch){
  const ids=batch.filter(r=>!r.mine&&!sent[op].has(r.id)).map(r=>r.id)
  for(const id of ids)sent[op].add(id)
  for(let i=0;i<ids.length;i+=20){
   if(locked||!room.open)return
   const Items=ids.slice(i,i+20)
   try{await api(op,{...opts(),Items})}
   catch{for(const id of Items)sent[op].delete(id)}
  }
 }
 function foreground(){
  return document.visibilityState==='visible'&&document.hasFocus()&&room.open&&!locked&&!q('.identity').open
 }
 function observed(){
  clearTimeout(viewTimer)
  if(!foreground())return
  viewTimer=setTimeout(()=>{
   if(!foreground())return
   const root=q('.lines').getBoundingClientRect()
   const visible=new Set()
   for(const el of room.querySelectorAll('.bubble:not(.own)')){
    const r=el.getBoundingClientRect()
    const pixels=Math.min(root.bottom,r.bottom)-Math.max(root.top,r.top)
    if(pixels>=Math.min(r.height,root.height)*.65)visible.add(+el.dataset.seq)
   }
   acknowledge('shown',rows.filter(r=>visible.has(r.seq)))
  },600)
 }
 function clear(text){
  locked=true;rows=[];cursor=0;revision++;savedDraft="";drafts.stop();release()
  q('.lines').replaceChildren()
  if(q('.identity').open)q('.identity').close()
  button.disabled=true;message.readOnly=true;status(text)
 }
 function connection(){
  const c=q('.chip')
  c.textContent=feed.label()
  c.classList.toggle('live',feed.online)
  c.title='本机与消息中继的连接状态，不表示好友在线'
  if(feed.revoked)clear('本设备已失去访问权限。请返回联系人。')
 }
 async function sync(){
  if(busy){force=true;return}
  if(!room.open||feed.revoked)return
  clearTimeout(timer);busy=true
  const turn=revision
  let retry=feed.online?60000:6500
  try{
   const v=await api('sync',{...opts(),Attempt:attempt})
   if(!room.open||feed.revoked)return
   if(locked){locked=false;controls()}
   const min=Date.now()/1000-604800
   const next=rows.concat(v.rows).filter(r=>!r.invalid&&r.at>min).slice(-100)
   let changed=false
   for(const r of next){
    const stage=r.mine?v.stages[r.id]:undefined
    if(r.stage!==stage){r.stage=stage;changed=true}
   }
   if(!cursor||cursor!==v.after||rows.length!==next.length||changed){rows=next;paint(q,rows,!cursor)}
   cursor=v.after
   acknowledge('opened',rows.filter(r=>!v.confirmed[r.id]))
   observed()
   if(sending||drafting||turn!==revision)retry=1500
   else{
    if(reconcile(v)){if(pending)retry=12000}
    else if(!message.value)status(v.rows.some(x=>x.invalid)?'已隔离无效签名或异常密文。':baseline)
    current.holding=!!pending
    layout(()=>drafts.sync(v.draft))
   }
  }catch(e){
   if(!room.open)return
   const rejected=/设备|用户|身份|签名|授权|好友/.test(e.message)
   if(rejected)clear('无法确认本次会话的权限。请返回联系人。')
   else if(pending||checking){checking=true;controls();status('暂时无法核对，恢复连接后只查记录。')}
   else status(e.message+'。将自动重试同步。'+(drafts.dirty()?'未保存的改动只在本窗口。':''))
   retry=rejected||e.message.includes('频繁')?30000:7500
  }finally{
   busy=false
   if(room.open&&!feed.revoked)timer=setTimeout(sync,force?110:retry)
   force=false
  }
 }
 button.onclick=async()=>{
  if(locked||sending||checking||drafting||(!pending&&!message.value.trim()))return
  if(!pending&&!drafts.review())return
  if(pending&&!possible()){status('正在核对原消息…');await sync();return}
  if(!pending&&new TextEncoder().encode(message.value).length>1400){status('消息超过 1400 字节，请分开发送。');return}
  if(pending&&!confirm('先检查原消息。仍未确认时，仅重试同一份密文，不创建新消息。继续？'))return
  sending=true;revision++;controls();clearTimeout(recheckTimer)
  if(!pending)attempt=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
  status(pending?'正在核对原消息…':'正在确认接收设备并加密…')
  try{
   if(pending)await api('retryLine',{...opts(),ID:pending.id})
   else await api('line',{...opts(),Text:message.value,Attempt:attempt,DraftID:drafts.source()})
   drafts.retire()
   clearTimeout(pushTimer)
   release()
   status('已入队，正在同步。')
   q('.lines').scrollTop=q('.lines').scrollHeight
  }catch(e){
   checking=true
   status(e.message+'。正在核对，请勿重复发送。')
  }finally{
   sending=false;revision++;controls()
   if(room.open&&!locked){message.focus();await sync()}
  }
 }
 message.onkeydown=e=>{if(!pending&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();button.click()}}
 const move=f=>{
  if(f&&f!==current&&canClose()){
   room.close();room.remove();chat(api,user,friends,f,feed)
  }else q('select').value=current.name
 }
 q('select').onchange=e=>move(friends.find(f=>f.name===e.target.value))
 const filter=q('aside input'),buttons=[...room.querySelectorAll('.rooms button')]
 buttons.forEach((b,i)=>b.onclick=()=>move(friends[i]))
 filter.oninput=()=>buttons.forEach((b,i)=>b.hidden=!('@'+friends[i].name).includes(filter.value.toLowerCase().trim()))
 function counts(){
  friends.forEach((f,i)=>{
   const n=feed.counts[f.epoch],tag=buttons[i].querySelector('b')
   tag.hidden=!n;tag.textContent=n?String(n):''
   const flag=f.holding?'待核对':f.draft?'草稿':''
   const marker=buttons[i].querySelector('em')
   marker.textContent=flag
   marker.hidden=!flag
   // The active thread already shows the full status above its composer.
   q('select').options[i].text='@'+f.name+(f===current?'':(flag?' · '+flag:'')+(n?' · '+n:''))
  })
 }
 function journal(holding=current.holding){
  current.holding=!!holding
  counts()
  feed.bus.dispatchEvent(new CustomEvent('journal',{detail:current}))
 }
 const drafts=draftShelf({q,room,current,api,opts,journal,status,layout,refreshThread:sync,fit:()=>layout(fitMessage),
  blocked:()=>locked||!!pending||sending||checking||drafting,
  begin(){drafting=true;revision++;controls()},
  end(){drafting=false;revision++;if(room.open)controls()}
 })
 function canClose(){
  if(drafting||sending)return false
  const unsaved=pending?!!savedDraft:drafts.dirty()
  return !unsaved||confirm('离开会丢弃还未保存的文字。继续？')
 }
 q('.dismiss').onclick=q('#back').onclick=()=>{if(canClose())room.close()}
 room.oncancel=e=>{if(!canClose())e.preventDefault()}
 room.onclose=()=>{drafts.stop();group.abort();clearTimeout(recheckTimer);clearTimeout(timer);clearTimeout(pushTimer);clearTimeout(viewTimer);rows=[];room.remove()}
 listen(feed.bus,'connection',connection);listen(feed.bus,'thread',()=>{clearTimeout(pushTimer);pushTimer=setTimeout(sync,100)});listen(feed.bus,'counts',counts)
 listen(message,'input',()=>layout(fitMessage));listen(window,'resize',fitMessage)
 listen(q('.lines'),'scroll',observed);listen(document,'visibilitychange',observed)
 listen(window,'focus',observed);listen(window,'blur',observed)
 listen(q('.identity'),'close',observed)
 connection();counts();message.focus();sync()
}

export function devicePanel({api,el,show,field,run,dlg,refresh,note},user){
 if(!user){
  const p=show('关联已有账号')
  el(p,'p','此设备将拥有自己的密钥。只同步配对后的私信，不能代替主设备添加好友、授权服务或调用模型。')
  const name=field(p,'主设备用户名','input')
  const go=el(p,'button','生成配对码');go.className='primary'
  run(go,async()=>{
   const Name=name.value.trim()
   const v=await api('join',{Name})
   const box=show('在主设备确认')
   el(box,'p','在主设备打开「设备管理」，输入以下配对码。5 分钟内有效。')
   el(box,'h2',v.code);el(box,'p','请逐字核对这台设备的签名公钥。');el(box,'small',v.key)
   const b=el(box,'button','主设备已确认，开始同步')
   run(b,async()=>{await api('connect',{Name});dlg.close();await refresh()})
  })
  return
 }
 const p=show('设备管理')
 const manage=async()=>{
  const v=await api('devices')
  if(!dlg.open)return
  el(p,'p',(v.linked?'当前为聊天副设备':'当前为主设备')+' · @'+user)
  el(p,'small',v.key)
  if(v.guest){
   el(p,'p','副设备授权到期时间 '+new Date(v.until*1000).toLocaleString())
   el(p,'small',v.guest)
   if(!v.linked){
    const revoke=el(p,'button','解除副设备')
    run(revoke,async()=>{if(!confirm('停止副设备收发？已读取的内容不会远程清除。'))return;await api('unpair',{ID:v.guest});show('已解除关联')})
   }
  }else{
   el(p,'p','在另一台未注册的设备上选择「关联已有账号」。配对后可用本账号收发私信，期限 30 天。')
   const code=field(p,'副设备的配对码','input')
   const button=el(p,'button','核对设备')
   run(button,async()=>{
    const Code=code.value.trim(),v=await api('preview',{Code})
    const box=show('核对公钥')
    el(box,'p','请与另一台设备逐字对照。确认后它能查看新私信并以你的身份发言。')
    el(box,'small',v.key)
    const ok=el(box,'button','公钥一致，允许同步')
    run(ok,async()=>{await api('attach',{Code,Card:v.card});show('配对成功');note('请在副设备上点击开始同步。')})
   })
  }
 }
 manage().catch(e=>note(e.message))
}
