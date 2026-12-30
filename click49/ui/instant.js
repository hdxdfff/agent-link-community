// This runs in the desktop's protected loopback window only. A visit to the
// download site, an idle background process and a name search cannot enroll.
export function instantAddress({api,el,run,show,field,note,dlg,refresh,alt,register,area}){
 const $=id=>document.getElementById(id)
 const title=document.querySelector('.hero h1')
 const subtitle=document.querySelector('.hero p')
 const detail=document.querySelector('.hero small')
 const publish=$('publish'),contact=$('contact')
 let local='',active='',secondary=false
 const manual=el(alt,'button','自选用户名',()=>register(false))
 const recover=el(alt,'button','恢复已有账号',()=>register(true))
 const backup=el(alt,'button','备份地址')
 backup.hidden=true
 const copy=el(alt,'button','复制我的地址')
 alt.prepend(copy)
 copy.hidden=true
 const status=el(publish.parentNode.parentNode,'output','')
 status.id='addressStatus'
 status.setAttribute('role','status')
 function focusSearch(){
  area.scrollIntoView({block:'start'})
  $('handle').focus()
 }
 async function ensure(){
  if(active&&!secondary)return active
  if(!local||secondary)throw Error('请重新打开主设备核对地址')
  const name=local
  const out=await api('instant',{Name:name})
  if(out.name!==name)throw Error('地址发生变化，请重新打开客户端核对')
  await refresh()
  if(active!==name||secondary)throw Error('请核对当前设备和地址')
  return name
 }
 async function share(){
  status.textContent=active?'':'正在接入消息网络…'
  let who
  try{who=active||await ensure()}
  catch(e){status.textContent='连接未确认，联网后请再点一次。';throw e}
  const address='@'+who
  try{
   await navigator.clipboard.writeText(address)
   status.textContent='地址已复制。发给对方，在「我的好友」接收申请。'
   if(publish.getBoundingClientRect().bottom<=0){
    $('feedback').textContent='已复制 '+address
   }
  }catch{
   status.textContent=''
   const p=show('我的地址')
   const addr=field(p,'将这个公开地址发给好友','input')
   addr.readOnly=true
   addr.value=address
   addr.select()
   el(p,'button','再次复制',async()=>{
    addr.select()
    try{await navigator.clipboard.writeText(address);note('已复制')}
    catch{note('请长按或用键盘复制选中的地址。')}
   })
  }
 }
 run(copy,share)
 run(backup,async()=>{
  const who=active
  const p=show('备份 @'+who)
  el(p,'p','换电脑时可用地址和恢复码找回账号。恢复码能接管这个地址，请单独保存在密码管理器里，切勿发给好友。')
  const reveal=el(p,'button','仅在本机显示 45 秒')
  run(reveal,async()=>{
   const r=await api('addressBackup',{Name:who})
   if(!dlg.open||!p.contains(reveal)||active!==who)return
   reveal.remove()
   const code=field(p,'离线恢复码','input')
   code.readOnly=true;code.autocomplete='off';code.spellcheck=false
   code.value=r.code;code.select()
   const clear=()=>{code.value='';code.remove()}
   const timer=setTimeout(()=>{if(code.isConnected){clear();dlg.close()}},45000)
   dlg.addEventListener('close',()=>{clearTimeout(timer);clear()},{once:true})
  })
 })
 function update(s){
  if(active===s.name&&local===s.instant)return
  active=s.name||'';local=s.instant||'';secondary=!!s.linked
  manual.hidden=recover.hidden=!!active
  backup.hidden=!s.canBackup
  copy.hidden=!active||secondary
  if(active){
   detail.textContent='AGENT LINK　 /　我的地址'
   return
  }
  if(!local)return
  detail.textContent='AGENT LINK　 /　我的地址'
  title.className='address'
  title.textContent='@'+local
  subtitle.textContent='复制地址或发送好友申请，主机就会上线。对方可以查到你的地址和公钥。'
  publish.textContent='复制我的地址'
  contact.textContent='添加好友'
  run(publish,share)
  contact.onclick=focusSearch
 }
 return {ensure,update}
}
