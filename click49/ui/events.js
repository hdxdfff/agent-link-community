// A socket can only invalidate local views. Every update requires signed API calls.
export function subscribe(api){
 const bus=new EventTarget()
 const state={online:false,revoked:false,counts:{},bus}
 const emit=type=>bus.dispatchEvent(new Event(type))
 let last={},reading=false,repeat=false,next=Date.now()+30000,mailTimer
 async function inbox(){
  if(state.revoked)return
  if(reading){repeat=true;return}
  reading=true
  try{const data=await api('inbox');if(!state.revoked)state.counts=data}
  catch{if(state.revoked)state.counts={}}
  finally{
   reading=false;emit('counts')
   if(repeat){repeat=false;setTimeout(inbox,200)}
  }
 }
 async function listen(){
  while(document.querySelector('#network')){
   try{
    const v=await api('watch',{After:last.Version||0})
    if(state.online&&!v.Online)next=Date.now()+25000
    state.online=v.Online
    state.revoked=v.Revoked
    if(v.Revoked)state.counts={}
    if(v.Version!==last.Version)emit('connection')
    if(v.Contacts!==last.Contacts)emit('contacts')
    if(v.Thread!==last.Thread)emit('thread')
    if(v.Mail!==last.Mail){clearTimeout(mailTimer);mailTimer=setTimeout(inbox,210)}
    last=v
   }catch{
    state.online=false;emit('connection')
    await new Promise(r=>setTimeout(r,5000))
   }
  }
 }
 state.refresh=()=>{
  if(Date.now()<next)return
  next=Date.now()+(state.online?120000:25000)
  inbox()
 }
 state.label=()=>state.revoked?'设备已停用':state.online?'实时连接':'重连中'
 listen()
 return state
}
export function options({api,el,show,run,dlg,note},prefs){
 const p=show('通知与回执')
 function toggle(text,checked){
  const label=el(p,'label','');label.className='preference'
  const box=el(label,'input','');box.type='checkbox';box.checked=checked
  el(label,'span',text)
  return box
 }
 const alerts=toggle('桌面消息通知',prefs.Alerts)
 el(p,'p','客户端在后台运行时，只提醒有新消息。系统可能限制通知。')
 const receipts=toggle('向好友发送「已显示」回执',prefs.ReadReceipts)
 el(p,'p','本机在前台显示消息后才发送。发出的「已显示」也会同步到本账号其他设备的未读数。关闭后，新的显示进度只记在本机。「已解密」仍自动发送。')
 const b=el(p,'button','保存设置');b.className='primary'
 run(b,async()=>{
  await api('prefs',{Alerts:alerts.checked,ReadReceipts:receipts.checked})
  dlg.close();note('本机设置已保存。')
 })
}
