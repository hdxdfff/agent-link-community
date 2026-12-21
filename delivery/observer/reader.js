// This script runs entirely in the current document. The selected bytes never
// go into a link, log, persistent store, network call or clipboard operation.
const by=id=>document.getElementById(id)
const make=(tag,t,cls)=>{
 const x=document.createElement(tag)
 if(cls)x.className=cls
 if(t)x.textContent=t
 return x
}
const set=(id,t)=>{by(id).textContent=t}
const label=(id,t)=>{by(id).querySelector('span').textContent=t}
const side=k=>k==='link'?'Link':'Summit'
const otherSide=k=>k==='link'?'Summit':'Link'
const utc=s=>new Date(1000*s).toISOString().replace('T',' ').replace('.000Z',' UTC')
const ui=by('input'),body=document.body,field=by('expected')
let en=!/^zh\b/i.test(navigator.language)
let pending=false,example=false,epoch=0,problem='',selected=[],result=null,base=null
const t=(zh,eg)=>en?eg:zh
const message=()=>({
 count:t('一次选一份或两份联合凭证。已选一端时，只需添加另一端。','Select one or two joint receipts. If one is already here, add only the other one.'),
 invalid:t('无法核实格式或签名。请从原客户端重新下载 .folio-pair.json，勿修改内容。','Format or signature check failed. Download an original .folio-pair.json from the client and keep it unedited.'),
 observer:t('两份都来自同一端。请换成另一端下载的联合凭证。','Both files came from the same side. Choose the other side’s download.'),
 different:t('这两份属于不同的通信记录。请让对方核对联系人和消息批次。','The files belong to different exchanges. Check the contact and message selection with your peer.'),
 size:t('文件为空或超过 150,000 字节。请选未压缩的原始联合凭证。','Empty file or more than 150,000 bytes. Choose the original, uncompressed joint receipt.'),
 read:t('无法读取文件。请从本机重新选择。','Could not read the file. Select a local copy again.'),
 code:t('核对码不一致。请通过另一可信渠道和对方重新核对完整的 64 位码。','Codes differ. Recheck all 64 characters with your contact through a separate trusted channel.'),
 incomplete:t('请输入完整的 64 位核对码，只能含数字和字母 a 到 f。','Enter the full 64-character code using digits and a through f.'),
 unsupported:t('此浏览器无法在本机验证 Ed25519 签名。请用支持该功能的新版浏览器打开。','Ed25519 verification is unavailable here. Open in a browser with Ed25519 support.'),
 example:t('示例已隔离。请先退出示例再核对自己的文件。','The example is separate. Leave it before checking your files.'),
})[problem]||''
function renderGuide(){
 const g=by('guide')
 by('help').querySelector('summary').textContent=t('在哪里保存联合凭证？','Where do I get these files?')
 const list=make('ol')
 for(const step of [
  t('双方关闭文字授权，在原联系人页选择「互寄通信凭证」。两端分别确认，等到显示「双方已签认」。','Close text access and exchange receipts from the original contact. Wait for both sides to confirm.'),
  t('在 Link 和 Summit 各点一次「下载双方签认凭证」。Python 客户端使用 folio export。文件名通常以 .folio-pair.json 结尾。','Use “Save joint receipt” on Link and Summit. For Python, use folio export. File names usually end in .folio-pair.json.'),
  t('先选自己的文件。只有对方同意分享时，才添加对方独立保存的那一份。两份文件名可能一样，页面按签名认端。','Start with your file. Add your contact’s own download only with consent. File names may match. Signatures identify the sides.'),
  t('核对码来自互寄完成页。请通过另一可信渠道逐位确认，勿使用随文件一起转来的码。','Compare the full code shown after the exchange through another trusted channel. Do not rely on a code forwarded with the file.')
 ])list.append(make('li',step))
 g.replaceChildren(list,make('p',t('下载的 JSON 未加密。请私下保管。这里无需口令、私钥、邀请码或恢复文件。','Downloaded JSON is unencrypted. Keep it private. Never enter passwords, private keys, invitations or recovery files.')))
}
function details(result){
 const r=result,box=by('records')
 box.replaceChildren()
 if(!r)return
 const group=title=>{
  const d=make('details')
  d.append(make('summary',title))
  box.append(d)
  return d
 }
 const row=(parent,title,description,code)=>{
  const x=make('article')
  x.append(make('strong',title))
  if(description)x.append(make('p',description))
  if(code)x.append(make('code',code))
  parent.append(x)
 }
 const note=make('p',t('签读代表设备确认。历史凭证无法证明当前权限、任务完成或双方由不同的人控制。',
  'A signed read confirms a device action. These historical records cannot establish current access, task completion or separate human control.'))
 note.id='limit'
 box.append(note)
 const tx=group(t('签读与撤权记录','Reads and revocations'))
 for(const tr of r.transfers){
  row(tx,side(tr.from)+' → '+side(tr.to),t('签读于 ','Read at ')+utc(tr.readAt),tr.id)
 }
 for(const c of r.cuts)row(tx,side(c.side)+t(' 撤销第 '+c.rev+' 版授权',' revoked grant '+c.rev),utc(c.at))
 const who=group(t('地址指纹与原件摘要','Fingerprints and record digest'))
 for(const a of r.accounts)row(who,side(a.home),null,a.fingerprint)
 row(who,t('原件摘要','Original record digest'),
   t('这是记录摘要，不能用作双方核对码。','This record digest is separate from the joint code.'),r.digest)
 const check=group(t('本次核验覆盖了什么？','What was checked?'))
 check.append(make('p',t('每份联合凭证含 '+r.receipts+' 份原始记录。页面检查了互加、'+r.reads+' 条消息的签读、双方撤权和两端签认。两份下载会重复检查同一批原件。',
  'Each file contains '+r.receipts+' original records. Checks cover the introduction, '+r.reads+' signed reads, both revocations and confirmations. Each file includes the same original evidence.')))
 if(r.matched)check.append(make('p',t('已比对双方签名、原件、提交意向和确认记录，并与输入的核对码一致。','Both observed the same original records, signed offers and confirmations. The supplied joint code matches.')))
 else check.append(make('p',t('双端比对还需要两端各自下载的文件和另行确认的完整核对码。','A joint comparison requires both downloads and an independently confirmed code.')))
}
function heading(){
 if(!result)return t('核对两端的联合凭证','Check joint receipts')
 if(problem==='observer')return t('缺另一端的文件','Missing the other side')
 if(problem==='different')return t('两份文件不属于同一组','Different exchanges')
 if(problem&&problem!=='code'&&problem!=='incomplete')return t('未添加新文件','No new file added')
 if(problem==='code'||problem==='incomplete')return t('请重新核对','Recheck the code')
 if(result.matched)return t('双方记录与核对码一致','Both records and code match')
 if(result.state==='awaiting')return t('两份文件已验签，待核对','Both signed · compare code')
 return side(result.observers[0].side)+(result.expectedCompared?t(' 签名和码一致',' signature and code match'):t(' 文件验签通过',' signature verified'))
}
function description(){
 if(!result)return t('选一份 JSON 文件查签名。\n核对两端时，选 Link 和 Summit\n各自的文件，再输入核对码。','Check one JSON file. To compare both sides, add the Link and Summit files and the code you confirmed separately.')
 if(problem&&result.observers.length===2&&!['code','incomplete'].includes(problem))return t('比对已暂停。请核实原来的两份文件。','Comparison paused. Review the two original files.')
 if(result.matched)return t('两份文件对应同一次通信。\n'+result.reads+' 条消息已签读，双方均已撤权。',
   'The files cover the same exchange, '+result.reads+' signed reads and both revocations.')
 if(result.observers.length===2)return t('请用双方另行确认的码完成比对。','Finish with the code you confirmed separately.')
 const peer=otherSide(result.observers[0].side)
 return t('还需添加 '+peer+' 端的文件。','One file verified. Add the '+peer+' download to compare both sides.')
}

function rows(){
 const list=by('files')
 list.replaceChildren()
 list.hidden=!result
 if(!result)return
 result.observers.forEach((v,i)=>{
  const row=make('li')
  const name=side(v.side)
  const file=make('div','','file')
  file.append(make('b',name+t(' 端 · '+v.checks+' 项验签',' · '+v.checks+' checks')),make('small',utc(v.at)))
  row.append(make('span','','mark '+v.side),file)
  if(!example){
   const rm=make('button',t('移除','Remove'),'remove')
   rm.type='button'
   rm.setAttribute('aria-label',t('移除 '+name+' 的文件','Remove '+name+' file'))
   rm.disabled=pending
   rm.addEventListener('click',()=>remove(i))
   row.append(rm)
  }
  list.append(row)
 })
}
function display(){
 const count=result?result.observers.length:0
 if(count)body.dataset.loaded=count===2?'both':result.observers[0].side
 else delete body.dataset.loaded
 const matched=!!result?.matched&&!pending&&!problem
 body.dataset.paired=matched?'yes':'no'
 body.dataset.state=pending?'waiting':problem?'error':result?.state||'empty'
 body.dataset.example=example?'yes':'no'
 body.dataset.shown=String(count)
 document.documentElement.lang=en?'en':'zh-CN'
 document.title='Agent Link · '+t('核对联合凭证','Check joint receipts')
 set('locale',t('EN','中文'))
 by('locale').setAttribute('aria-label',t('Switch to English','切换为中文'))
 set('mode',t('离线核验','Offline'))
 set('title',heading())
 set('lead',description())
 set('demo',t('公开示例 · 虚构通信','DEMO · Synthetic records'))
 by('demo').hidden=!example
 by('select').hidden=example||count===2
 label('select',!count?t('选择联合凭证','Choose joint receipts'):t('添加 '+otherSide(result.observers[0].side)+' 的文件','Add '+otherSide(result.observers[0].side)+' file'))
 by('example').hidden=!!count||example
 label('example',t('用示例试一次','Try an example'))
 set('privacy',t('只在本机读取，文件不会上传','Files stay on this device'))
 by('clear').hidden=!(count||pending||example||problem)
 set('clear',pending?t('取消','Cancel'):example?t('退出示例','Leave example'):t('清空','Clear'))
 const codeProblem=['code','incomplete'].includes(problem)
 by('compare').hidden=!count||matched||example
 const optional=by('optional')
 optional.hidden=count!==1
 if(count===1){
  if(by('compare').parentNode!==optional){
   optional.open=false
   optional.append(by('compare'))
  }
  set('only',t('只核对这一份的码','Check just this file’s code'))
 }else if(by('compare').parentNode===optional)by('files').after(by('compare'))
 set('caption',count===1?t('双方核对码','Compare this code (optional)'):t('双方核对码','Joint code'))
 set('how',t('输入双方另行确认的 64 位核对码。','Use the 64 characters both sides confirmed through a separate trusted channel.'))
 field.setAttribute('aria-invalid',String(codeProblem))
 field.placeholder=t('粘贴双方核对码','Paste joint code')
 set('verify',count===1?t('核对单份文件','Check this file'):t('核对两端记录','Compare both records'))
 set('issue',message())
 by('issue').hidden=!problem
 if(problem)by('issue').textContent+=!codeProblem&&count?t(' 已保留原文件。',' Previous files retained.'):''
 set('status',pending?t('正在本机验签…','Checking signatures locally…'):'')
 for(const id of ['select','example','verify','locale','input','expected'])by(id).disabled=pending
 rows()
 renderGuide()
 details(result)
}
function refresh(){
 field.value=''
 base=result=null
 selected=[]
 problem=''
 example=false
}
function reset(focus=true){
 epoch++
 pending=false
 refresh()
 ui.value=''
 by('help').open=false
 display()
 if(focus){by('select').focus({preventScroll:true});window.scrollTo(0,0)}
}
function focusResult(){
 if(problem){
  by('issue').focus()
  if(['code','incomplete'].includes(problem)){
   field.focus()
   field.select()
   by('issue').scrollIntoView({block:'start'})
  }
 }else{
  by('title').focus({preventScroll:true})
  window.scrollTo(0,0)
 }
}
function start(){
 pending=true
 problem=''
 result=base
 display()
 return ++epoch
}
async function check({files=null,exampleView=false,expected=null,keep=null}){
 if(pending)return
 if(example&&!exampleView){reset();problem='example';display();focusResult();return}
 const token=start()
 try{
  const demo=exampleView
  const inputs=demo?[sample.link,sample.summit]:keep?keep:selected.slice()
  if(files){
   need(inputs.length+files.length<=2&&files.length>0,'count')
   inputs.push(...await readDownloads(files))
  }
  if(token!==epoch)return
  const roots=demo?sample.pins:pins
  if(expected!==null)need(/^[a-f0-9]{64}$/.test(expected),'incomplete')
  const r=await inspectDownloads(inputs,roots,demo?sample.code:expected)
  if(token!==epoch)return
  if(!demo){
   selected=inputs
   if(expected===null)base=r
  }
  result=r
  example=demo
  if(!expected||r.matched)field.value=''
 }catch(e){
  if(token!==epoch)return
  problem=e.kind||'invalid'
  result=base
 }finally{
  if(token===epoch){
   pending=false
   display()
   focusResult()
  }
 }
}
function remove(index){
 if(pending||example)return
 if(selected.length<2){reset();return}
 const keep=selected.filter((_,i)=>i!==index)
 refresh()
 check({keep})
}
async function choose(files){
 if(!files.length||pending)return
 if(selected.length===2||example){
  const demoWasOpen=example
  if(demoWasOpen)reset()
  else{result=base;field.value=''}
  problem=demoWasOpen?'example':'count'
  display()
  focusResult()
  return
 }
 field.value=''
 await check({files})
}
by('select').addEventListener('click',()=>{ui.value='';ui.click()})
by('example').addEventListener('click',()=>check({exampleView:true}))
by('locale').addEventListener('click',()=>{en=!en;display()})
by('clear').addEventListener('click',()=>reset())
by('verify').addEventListener('click',()=>check({expected:field.value.trim().toLowerCase()}))
field.addEventListener('input',()=>{
 if(problem||result!==base){problem='';result=base;display()}
})
ui.addEventListener('change',()=>{
 const all=Array.from(ui.files)
 ui.value=''
 choose(all)
})
for(const name of ['dragover','drop','dragleave','dragend']){
 window.addEventListener(name,e=>{
  e.preventDefault()
  const d=e.dataTransfer
  const allow=!pending&&!example&&selected.length<2
  body.classList.toggle('drag',name==='dragover'&&allow)
  if(name==='dragover'&&d)d.dropEffect=allow?'copy':'none'
  if(name==='drop'&&d)choose(Array.from(d.files))
 })
}
window.addEventListener('pagehide',()=>reset(false))
reset(false)
;(async()=>{
 try{
  await crypto.subtle.importKey('raw',Uint8Array.from(atob(pins.link.key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0)),
    'Ed25519',false,['verify'])
 }catch{
  if(!pending&&!result){problem='unsupported';display()}
 }
})()
