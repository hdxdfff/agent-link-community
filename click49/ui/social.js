import {chat,devicePanel} from './conversation.js'
import {subscribe,options} from './events.js'
import {home,initial} from './network.js'
import {contactAccess,hostProbe} from './contact-access.js'
import {instantAddress} from './instant.js'
const $=id=>document.getElementById(id)
const engines={sdk:'本机程序',local:'提供方本机',openai:'OpenAI',claude:'Claude',gemini:'Gemini',deepseek:'DeepSeek'}
const names={agent:'我的 Agent 程序',summary:'一句话摘要',translate:'翻译成英语',bytes:'字节统计'}
export function setup({api,el,run,show,field,note,select,dlg,refresh,call,publish}){
 const area=home();initial(area)
 const manage=contactAccess({api,el,run,show,select,dlg,note})
 let feed,prefs,refreshAgain=false
 let linked=false,user='',prev='',last=0,working=false
 const code=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').slice(0,43)
 const error=e=>{if($('feedback'))$('feedback').textContent=e.message}
 const banner=t=>$('feedback').textContent=t
 function register(recovery){
  const p=show(recovery?'在新设备恢复':'注册公开用户名')
  const n=field(p,'全网唯一的用户名','input')
  n.placeholder='4–24 位，字母开头，例如 sky_27';n.autocomplete='off'
  el(p,'p',recovery?'恢复后原设备失去该账号的联网权限，好友和授权需要重新确认。旧设备与历史消息不会被远程清除。':'公开用户名与公钥绑定。恢复码只在本机生成，请保存在密码管理器。恢复码能接管用户名，切勿发送给他人。')
  const s=field(p,'离线恢复码','input');s.autocomplete='off';s.type='password'
  if(!recovery){s.value=code();s.readOnly=true;el(p,'button','显示或隐藏',()=>s.type=s.type==='text'?'password':'text')}
  const go=el(p,'button',recovery?'恢复并撤销旧设备':'已保存恢复码，注册');go.className='primary'
  run(go,async()=>{
   if(!recovery&&s.type==='password'&&!s.dataset.viewed)throw Error('请先显示并保存恢复码')
   if(recovery&&!confirm('确认在当前设备接管用户名并清空原好友授权？'))return
   await api(recovery?'recover':'enroll',{Name:n.value,Code:s.value.trim()})
   s.value='';dlg.close();await refresh();$('network').scrollIntoView()
  })
  if(!recovery)p.querySelector('button').addEventListener('click',()=>{s.dataset.viewed='yes'})
 }
 dlg.addEventListener('close',()=>{$('sheet').replaceChildren()})
 async function grant(f){
  const p=show('授权给 @'+f.name)
  const type=select(p,'可调用的能力',names)
  type.value='bytes'
  const model=select(p,'推理位置与模型',{'':'读取可用模型…'})
  const minutes=select(p,'授权时长',{15:'15 分钟',60:'1 小时',1440:'24 小时'})
  const limit=select(p,'请求上限',{1:'1 次',2:'2 次',3:'3 次',10:'10 次'})
  const alert=el(p,'p','')
  const go=el(p,'button','确认授权');go.className='primary';go.disabled=true
  const [local,cloud]=await Promise.all([api('models'),api('providers')])
  const options=[...local.map(n=>['local',n]),...Object.entries(cloud)]
  model.replaceChildren(...(options.length?options.map(([id,n],i)=>new Option(engines[id]+' · '+n,''+i)):[new Option('无可用模型，可选字节统计','')]))
  const chosen=()=>type.value==='agent'?['sdk','']:type.value==='bytes'?['local','']:options[model.value]||[]
  type.onchange=model.onchange=()=>{
   const [id]=chosen()
   const external=id==='sdk'
   model.parentNode.hidden=type.value==='bytes'||external;go.disabled=!id
   minutes.querySelector('[value="1440"]').disabled=external
   limit.querySelector('[value="10"]').disabled=external
   if(external&&+minutes.value>60)minutes.value='15'
   if(external&&+limit.value>3)limit.value='1'
   if(external){
    alert.textContent='允许你在本机启动的 SDK 程序读取这个好友发来的服务请求并提交回答。不会开放聊天记录。请仅运行可信程序。'
    return
   }
   alert.textContent=!id?'请启动本机 Ollama 或为客户端配置云端模型。':id==='local'?'本机在线时自动处理。删除好友或撤销授权后停止接单。':'请求明文将交给 '+engines[id]+' 处理，可能产生服务商费用。仅允许无工具的文本生成。'
  }
  type.onchange()
  run(go,async()=>{
   const [id,n]=chosen()
   if(id!=='local'&&!confirm(alert.textContent))return
   const args=+limit.value>1?' --listen '+limit.value+' '+(+minutes.value*60):''
   await api('publish',{Card:f.card,Epoch:f.epoch,Kind:type.value,Model:n,Engine:id,Minutes:+minutes.value,Limit:+limit.value,Listed:0})
   dlg.close();await refresh()
   banner(id==='sdk'?'授权已建立。在安装包 sdk 目录运行 python agentlink52.py'+args+' 或 node agentlink52.mjs'+args+'，再请对方发起请求。':'授权已送达。对方可以从好友列表直接调用。')
  })
 }
 function invoke(f){
  const [,id,kind]=f.label.split('-')
  const p=show('@'+f.name+' · '+names[kind])
  el(p,'p','请求将由'+(engines[id]||id)+'处理，提供方能读取正文。请勿提交秘密。新请求将替换当前结果，请先确认回执已留存或导出。')
  const input=field(p,'请求正文（最多 1400 字节）')
  const b=el(p,'button','加密发送');b.className='primary'
  run(b,async()=>{
   await api('call',{Card:f.invite,Epoch:f.epoch,Text:input.value})
   dlg.close();await refresh();$('mine').scrollIntoView()
  })
 }
 function inspect(f){
  const p=show('@'+f.name)
  el(p,'p','签名已验证。请通过可信渠道核对公钥，用户名不能证明真实身份。')
  el(p,'small',f.card.split('.')[1])
  if(!linked&&user!==f.name){
   if(!user)el(p,'p','发出申请时会公开你的地址和公钥。好友只能聊天，助手权限由你另外开启。')
   const b=el(p,'button',f.incoming?'确认接受':'发送好友申请');b.className='primary'
   run(b,async()=>{await instant.ensure();await api('invite',{Card:f.card});dlg.close();await reload(true);area.scrollIntoView({block:'start'})})
  }
 }
 async function reload(force=false){
  if(working){refreshAgain=refreshAgain||force;return}
  if(!$('people')||!user||(!force&&Date.now()-last<(feed.online?90000:25000)))return
  last=Date.now();working=true
  try{
   const rows=await api(linked?'threads':'list'),hash=JSON.stringify(rows)
   if(!$('people')||prev===hash&&!force)return
   prev=hash;$('people').replaceChildren();banner('')
   if(!rows.length)initial(area)
   for(const f of rows){
    const p=el($('people'),'article','')
    el(p,'small',f.epoch?contactLabel(f):f.incoming?'收到好友申请':'等待对方确认')
    el(p,'h3','@'+f.name);el(p,'p',f.card.split('.')[1].slice(0,16)+'…')
    if(f.epoch){
     const b=el(p,'button','聊天',()=>chat(api,user,rows.filter(x=>x.epoch),f,feed))
     b.dataset.epoch=f.epoch
     if(linked)continue
     hostProbe({api,el,show,dlg,run},f,el(p,'button','测试连接'))
     run(el(p,'button','长期连接'),()=>manage(f))
     run(el(p,'button','授权服务'),()=>grant(f))
     if(f.invite){const [,id,kind]=f.label.split('-');el(p,'p',(engines[id]||id)+' · '+names[kind]+' · '+new Date(f.until*1000).toLocaleString()+' 到期');el(p,'button','发起请求',()=>invoke(f))}
    }else if(f.incoming)el(p,'button','核对并接受',()=>inspect(f))
    const del=el(p,'button',f.epoch?'删除好友':f.incoming?'拒绝':'撤回申请')
    run(del,async()=>{if(!confirm('解除双方关系并使原会话授权失效？'))return;await api('drop',{Card:f.card});await reload(true)})
   }
   counts()
  }catch(e){prev='';$('people').replaceChildren();error(e)}finally{working=false;if(refreshAgain){refreshAgain=false;setTimeout(()=>reload(true),240)}}
 }
 run($('searchName'),async()=>{const u=await api('find',{Name:$('handle').value});inspect(u)})
 $('handle').onkeydown=e=>{if(e.key==='Enter')$('searchName').click()}
 const alt=el(area,'div','');alt.className='hint'
 const instant=instantAddress({api,el,run,show,field,note,dlg,refresh,alt,register,area})
 const services=el(alt,'button','更多服务',()=>{
  const p=show('服务与邀请')
  el(p,'button','找服务',()=>{dlg.close();$('market').scrollIntoView();$('find').focus()})
  el(p,'button','凭名片提供服务',()=>publish().catch(error))
  el(p,'button','接收旧版邀请',()=>call())
 })
 const devices=el(alt,'button','关联已有账号',()=>devicePanel({api,el,show,field,run,dlg,refresh,note},user))
 const reloadBtn=el(alt,'button','刷新联系人',()=>reload(true));reloadBtn.hidden=true
 const connections=el(alt,'button','管理长期连接');connections.hidden=true
 run(connections,()=>manage())
 const conn=el(area,'small','');conn.className='socket'
 const tools=el(alt,'button','通知与回执',()=>options({api,el,show,run,dlg,note},prefs))
 tools.hidden=true
 function contactLabel(f){
  return f.holding?'双方已确认 · 待核对':f.draft?'双方已确认 · 本机草稿':'双方已确认'
 }
 const baseTitle=document.title
 function counts(){
  let all=0
  for(const b of area.querySelectorAll('button[data-epoch]')){
   const n=feed.counts[b.dataset.epoch]||0;all+=n
   b.textContent=n?'聊天 · '+n+' 条新消息':'聊天'
  }
  document.title=all?'('+all+') '+baseTitle:baseTitle
 }
 return s=>{
  prefs=s.prefs
  instant.update(s)
  if(s.name&&!user){
   user=s.name;linked=s.linked;
   feed=subscribe(api)
   feed.bus.addEventListener('contacts',()=>{if(!last||Date.now()-last>1200)reload(true);else setTimeout(()=>reload(true),1300)})
   feed.bus.addEventListener('counts',counts)
   feed.bus.addEventListener('journal',({detail:f})=>{
    for(const b of area.querySelectorAll('button[data-epoch]')){
     if(b.dataset.epoch===f.epoch)b.closest('article').querySelector('small').textContent=contactLabel(f)
    }
    // On the next normal reload also refresh the friend rows held in closures.
    prev=''
   })
   feed.bus.addEventListener('connection',()=>{
    conn.textContent=feed.revoked?'设备已停用，请核对关联状态。':feed.online?'已连接消息中继':'实时连接恢复中，自动补收消息'
    if(feed.revoked){prev='';$('people').replaceChildren()}
   })
   reloadBtn.hidden=false;devices.textContent='设备管理'
   if(linked){area.querySelector('.search').hidden=true;alt.querySelectorAll('button').forEach(b=>b.hidden=b!==devices&&b!==reloadBtn);$('who').textContent='设备管理';$('who').onclick=devices.onclick}
   const title=document.querySelector('.hero h1');title.textContent='@'+user;title.className='address'
   area.querySelector('h2').textContent='我的好友'
   $('publish').textContent='打开聊天　↗'
   $('publish').onclick=async()=>{try{const f=await api('threads');if(f.length)chat(api,user,f,f.find(x=>feed.counts[x.epoch])||f[0],feed);else{banner('还没有双方确认的联系人。');area.scrollIntoView()}}catch(e){error(e);area.scrollIntoView()}}
   $('contact').textContent='设备管理';$('contact').onclick=devices.onclick
   document.querySelector('.hero p').textContent=linked?'聊天副设备，配对后的消息会加密同步。':'点「测试连接」核对两台主机。开启「长期连接」后，后台也能回应测试。'

  }
  if(user){tools.hidden=false;connections.hidden=linked;services.hidden=linked;feed.refresh()}
  reload()
 }
}
