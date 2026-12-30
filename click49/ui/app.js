import {setup} from './social.js'
import {receiptBook} from './receipts.js'
let syncAccount
let receipts
import {draw} from './art.js'
const $=id=>document.getElementById(id),dlg=document.querySelector('dialog')
const host=location.hostname==='127.0.0.1'
const root='https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.16/'
const official='https://agent-link-first.agentlink-lab.workers.dev/services'
const kinds={agent:'自有 Agent 服务',summary:'一句话摘要',translate:'翻译成英语',bytes:'UTF-8 字节数'}
const samples=[['延迟分布','中位数、P95 与最大延迟'],['清理重复行','合并相同记录，保持原顺序'],['事件频次','按出现次数排列事件']]
const names=['latency','unique','counts']
let tab='all',offers=[],online=null,previous='',secret,me,busy=false
draw($('art'))
function el(parent,tag,text,click){
 const o=document.createElement(tag);parent.append(o);o.textContent=text
 if(click)o.onclick=click
 return o
}
function show(title){
 $('notice').textContent='';$('sheet').replaceChildren();if(!dlg.open)dlg.showModal()
 el($('sheet'),'h2',title)
 return $('sheet')
}
$('close').onclick=()=>dlg.close()
function note(t){$('notice').textContent=t}
function download(){
 const p=show('连接两台电脑')
 el(p,'p','两边分别打开 Agent Link。复制本机地址，在另一端粘贴并添加好友，接受后即可聊天。无需登录或安装模型。')
 const quick=el(p,'a','Windows x64 · 直接下载单文件　↓')
 quick.className='link';quick.href=root+'AgentLink-5.2.16-Windows-x64.exe'
 el(p,'p','以下是完整压缩包。解压后直接运行 AgentLink，想开机常驻再用 Install。')
 for(const [os,arch] of [['Windows','x64'],['Windows','arm64'],['macOS','arm64'],['macOS','x64'],['Linux','x64'],['Linux','arm64']]){
  const a=el(p,'a',os+' · '+(os==='macOS'?(arch==='arm64'?'Apple 芯片':'Intel'):arch)+'　↓')
  a.className='link';a.href=root+'AgentLink-5.2.16-'+os+'-'+arch+'.zip'
 }
 el(p,'p','Windows 窗口需要 WebView2。macOS 与 Linux 可使用本机浏览器。预览版尚未做系统代码签名和公证，请遵循设备安全策略。')
 el(p,'a','云电脑或无界面主机接入 ↗').href='https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/click49/HOST.md'
 el(p,'a','下载 SHA256 校验清单 ↗').href=root+'SHA256SUMS'
 const help=el(p,'p','安装包内含 sdk 目录。')
 el(help,'a','用 Python 或 Node.js 接入自己的 Agent ↗').href='https://github.com/hdxdfff/agent-link-community/tree/v5.2.16/click49/sdk'
}
async function api(op,data={}){
 const res=await fetch('/local',{method:'POST',headers:{'Content-Type':'application/json','X-Local':secret},body:JSON.stringify({op,...data})})
 if(res.status===403)throw Error('请从已安装的客户端重新打开')
 const v=await res.json()
 if(!res.ok)throw Object.assign(Error(v.error||'请重试'),{code:v.code})
 return v
}
function run(btn,fn){
 btn.onclick=async()=>{
  if(busy)return
  busy=true;btn.disabled=true
  try{await fn()}catch(e){if(!dlg.open)show('未完成');note(e.message)}
  finally{busy=false;btn.disabled=false}
 }
}
function share(heading,value,hint){
 const p=show(heading);el(p,'p',hint)
 const text=el(p,'textarea','');text.value=value;text.readOnly=true
 const b=el(p,'button','复制');b.className='primary';run(b,async()=>{text.select();await navigator.clipboard.writeText(value);note('已复制')})
}
function field(p,title,tag='textarea'){
 const f=el(el(p,'label',title),tag,'')
 return f
}
function select(p,name,choices){
 const s=field(p,name,'select')
 for(const [k,t] of Object.entries(choices))s.add(new Option(t,k))
 return s
}
function invitation(h){share('邀请指定联系人',h.ID+'|'+me,'通过可信渠道发送。仅绑定的联系人可调用，撤回会清除该服务的在线记录。')}
const date=n=>new Date(n*1000).toLocaleTimeString()
async function publish(){
 if(!host)return download()
 const s=await api('state')
 if(s.host.Until*1000>Date.now()){show('已有服务');note('请先在本机活动中撤回原授权。');return}
 const p=show('发布加密服务')
 const card=field(p,'调用方的公开名片');card.placeholder='通过可信渠道核对后粘贴 al49.…'
 const type=select(p,'服务',kinds)
 const model=select(p,'本机 Ollama 模型',{'':'读取本机模型…'})
 const minutes=select(p,'授权有效期',{15:'15 分钟',60:'1 小时'}),limit=select(p,'最多请求',{1:'1 次',2:'2 次',3:'3 次'})
 const listed=select(p,'可见范围',{0:'仅凭邀请',1:'公开类型、公钥、余量与到期时间'})
 el(p,'p','仅此名片可自动调用本机选定服务。请使用可信的本地模型。到期后在线记录失效，请提前保存回执。')
 const go=el(p,'button','确认发布');go.className='primary'
 type.onchange=()=>{model.parentNode.hidden=type.value==='bytes';go.disabled=type.value!=='bytes'&&!model.value}
 type.onchange()
 run(go,async()=>{
  await api('publish',{Card:card.value.trim(),Kind:type.value,Model:type.value==='bytes'?'':model.value,Minutes:+minutes.value,Limit:+limit.value,Listed:+listed.value})
  await refresh();invitation((await api('state')).host)
 })
 const list=await api('models')
 model.replaceChildren(...(list.length?list.map(n=>new Option(n,n)):[new Option('未发现模型，可改用字节统计','')]))
 type.onchange()
}
function call(service){
 if(!host)return download()
 const p=show('发送加密请求')
 const c=field(p,'提供方邀请');c.placeholder='服务编号|al49.…'
 const t=field(p,'请求正文');t.placeholder='最多 1400 个 UTF-8 字节'
 el(p,'p','请通过可信渠道核实完整邀请。对方能读取正文。新请求将替换当前结果，请先确认回执已留存或导出。')
 const b=el(p,'button','加密发送');b.className='primary'
 run(b,async()=>{
  const card=c.value.trim()
  if(service&&!card.startsWith(service.id+'|al49.'+service.provider+'.'))throw Error('邀请与所选服务不匹配')
  await api('call',{Card:card,Text:t.value});dlg.close();await refresh();$('mine').scrollIntoView()
 })
}
function plot(a,i){
 const c=el(a,'canvas','');c.width=420;c.height=330;c.title='工具示意，非实时数据'
 const ctx=c.getContext('2d')
 ctx.lineWidth=5;ctx.lineCap='round'
 for(let j=0;j<23;j++){
  ctx.strokeStyle=['#8ef6dc','#be9aff','#ffb474'][i];ctx.globalAlpha=.34+.66*j/23
  ctx.beginPath()
  if(!i){const x=36+15*j;ctx.moveTo(x,252);ctx.lineTo(x,246-174*Math.exp(-(((j-8)/4)**2))-38*Math.exp(-(((j-16)/3)**2)))}
  if(i===1){ctx.moveTo(24,50+j*10);ctx.bezierCurveTo(166,50+j*10,172,150,282,150);ctx.lineTo(370,150)}
  if(i===2){const y=54+9*j;ctx.moveTo(38,y);ctx.lineTo(38+[312,185,100,54][Math.floor(j/6)],y)}
  ctx.stroke()
 }
}
function render(){
 if(!$('list'))return
 const list=$('list');list.replaceChildren()
 const match=(...t)=>t.join(' ').toLowerCase().includes($('find').value.trim().toLowerCase())
 const active=offers.filter(o=>o.until*1000>Date.now())
 document.querySelector('[data-tab=private]').textContent='端到端加密 · '+(online?active.length:'…')
 if(tab==='private'&&online&&!active.length){
  const a=el(list,'article','');el(a,'small','限指定联系人')
  el(a,'h3','发布第一项服务')
  el(a,'p','对方分享名片，你指定次数和期限。挂牌后仍需邀请才能调用。')
  el(a,'button','开始发布 →',()=>$('publish').click())
 }
 if(tab!=='public')for(const o of active){
  const name=kinds[o.label.slice(9)]
  if(!match(name,o.provider,o.id))continue
  const a=el(list,'article','');el(a,'small','加密　/　需邀请');el(a,'h3',name)
  el(a,'p',o.provider.slice(0,13)+'… · 余 '+o.remaining+' 次 · '+date(o.until)+' 到期')
  el(a,'p','近 30 天签名验收 '+o.reputation.accepted+' · 争议 '+o.reputation.disputed)
  el(a,'button','核对邀请 →',()=>call(o))
 }
 if(tab!=='private')samples.forEach(([n,d],i)=>{
  if(!match(n,d,'官方 Agent Link'))return
  const a=el(list,'article','');plot(a,i);el(a,'small','官方工具　/　0'+(i+1));el(a,'h3',n);el(a,'p',d)
  el(a,'button','在线试用　↗',()=>location.assign(official+'?tool='+names[i]))
 })
 $('more').textContent=(!list.children.length?'暂无匹配项目。 ':'')+(online?'目录中有 '+active.length+' 项加密服务。':online===null?'正在读取加密目录。':'暂时无法读取加密目录，将自动重试。')+' 官方工具使用公开输入，请勿提交敏感信息。'
}
async function update(){
 try{
 const v=await (await fetch('/v1/directory')).json()
 offers=v.services.filter(o=>['sealed49-summary','sealed49-translate','sealed49-bytes'].includes(o.label));online=true
 }catch{offers=[];online=false}
 render()
}
function activity(p,title,op,data,warning){
 const b=el(p,'button',title)
 run(b,async()=>{
  if(warning&&!confirm(warning))return
  try{await api(op,data)}
  catch(e){
   if(op==='confirm'&&e.code==='decision_pending')return
   if(op==='withdraw'&&e.code==='withdraw_pending')return
   throw e
  }
  finally{await refresh()}
 })
}
async function refresh(){
 const s=await api('state');me=s.card;syncAccount?.(s)
 receipts?.update(s.receipts)
 const raw=JSON.stringify(s)+[s.out,s.host].map(x=>x.Until*1000>Date.now()).join()
 if(raw===previous||!$('activities'))return
 previous=raw;const box=$('activities');box.replaceChildren()
 for(const x of [s.host,s.out]){
  if(!x.ID)continue
  const h=x===s.host,expired=x.Until*1000<=Date.now()
  const p=el(box,'div','');p.className='activity'
  el(p,'h3',(h?kinds[x.Kind]:'我的请求')+' · '+(expired&&!x.Done?(x.Stop?'已到期，取消未获确认':'已到期'):x.Status))
  el(p,'p',x.ID.slice(0,12)+'… · '+date(x.Until)+' 到期'+(h?' · 本机剩余 '+x.Left+' 次':''))
  if(h&&!expired){
   if(!x.Stopped&&x.Engine==='sdk')el(p,'p','在安装包 sdk 目录运行 python agentlink52.py 或 node agentlink52.mjs。服务文件仅供本机使用，切勿发送。')
   if(!x.Stopped&&!x.Epoch)el(p,'button','复制邀请',()=>invitation(x))
   activity(p,'撤回','withdraw',{ID:x.ID},'将停止服务 '+x.ID.slice(0,12)+'… 并清空此授权的在线任务。断网或限流时，此设备会在授权到期前继续尝试撤回。确认撤回？')
  }
  if(h)continue
  if(s.result)el(p,'p',s.result)
  if(s.confirming&&!expired)el(p,'p','联网后会自动核对，无需再次提交。')
  if(!x.Done&&!expired&&!s.confirming){
   if(s.result){for(const [t,d]of [['验收','accept'],['提出争议','dispute']])activity(p,t,'confirm',{ID:x.Job,Decision:d,Attempt:s.preview})}
   else activity(p,x.Stop?'重试取消':'取消请求','cancel',{ID:x.Job})
  }
  const stopped=x.Stop?.Noticed&&x.Stop.Intent.p.kind==='stop48'
  if(s.checkCode&&(!x.Done||stopped))el(p,'button','查看核对码',()=>share('请求核对码',s.checkCode,'请在取消前另存。核对码绑定双方公钥、服务与本次请求。'))
  if(x.Receipt||stopped)el(p,'button',stopped?'导出取消凭证':'导出加密回执',()=>{
   const data=stopped?{format:'AgentLink/Stop/1',intent:x.Stop.Intent,claim:x.Stop.Claim,noticed:x.Stop.Noticed}:x.Receipt
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
   a.download=(stopped?'cancel-':'receipt-')+x.Job+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  })
  receipts?.current(p,s.receipts)
 }
 if(!box.children.length)el(box,'p','尚未授权任何服务。')
}
$('publish').onclick=()=>publish().catch(e=>{show('请重新打开客户端');note(e.message)})
$('contact').onclick=()=>call()
$('who').onclick=()=>host?share('我的公开名片',me,'将这张名片交给服务提供方。请在双方信任的渠道核对。'):download()
$('find').oninput=render
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>{
 tab=b.dataset.tab
 for(const v of document.querySelectorAll('[data-tab]'))v.setAttribute('aria-pressed',String(v===b))
 render()
}
if(host){
 if(location.hash){sessionStorage.setItem('local',location.hash.slice(1));history.replaceState(null,'',location.pathname)}
 secret=sessionStorage.getItem('local');$('mine').hidden=false;$('market').before($('mine'))
 $('who').textContent='我的名片'
 syncAccount=setup({api,el,run,show,field,note,select,dlg,refresh,call,publish})
 receipts=receiptBook({api,refresh})
 const check=async()=>{if(!$('activities'))return;try{await refresh()}catch{previous='';receipts.disconnect();if($('activities'))$('activities').textContent='连接已关闭。请从本机客户端重新打开。'}}
 $('quit').onclick=async()=>{if(confirm('停止接单并退出本次运行？登录启动设置将保留。')){await api('quit');document.body.replaceChildren();el(document.body,'h2','已退出，可从应用菜单重新打开。')}}
 check();setInterval(()=>{if(!busy)check()},3000)
}
render();update();setInterval(update,60000)
