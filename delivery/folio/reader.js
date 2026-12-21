// The two verification paths never combine. Only the explicit sample button
// uses laboratory roots. File data is never interpreted as HTML or a path.
const $=id=>document.getElementById(id)
const translated=[...document.querySelectorAll('[data-en]')].map(x=>[x,x.textContent,x.dataset.en])
const text=(zh,en)=>english?en:zh
const box=(tag,value,style)=>{
 const x=document.createElement(tag)
 if(style)x.className=style
 if(value!==undefined)x.textContent=value
 return x
}
const names={link:'Link',summit:'Summit'}
const iso=t=>new Date(t*1000).toISOString().replace('T',' ').replace('.000Z',' UTC')
const trigger=(label,fn)=>{
 const b=box('button',label)
 b.type='button'
 b.addEventListener('click',fn)
 return b
}
let english=false,pending=false,example=false,last=null,selected=[],issue=null
const file=$('files'),view=$('report'),drag=document.querySelector('.drop')
const sampleRecords=sample.records.map(x=>JSON.stringify(x))
function message(){
 const n=$('notice')
 n.hidden=!issue
 if(!issue){n.textContent='';return}
 let s=({
  count:text('一次可选 1 到 52 份凭证。','Choose between 1 and 52 receipts.'),
  size:text('请选择不超过 12 KiB 的原始 JSON 凭证。','Choose original JSON receipt files no larger than 12 KiB each.'),
  pair:text('联系人地址不一致。请分开核对不同联系人。','These files name different contacts. Check each pair separately.'),
  room:text('两份互加记录无法配对。请使用同一次邀请的发起方和加入方回执。','Use one host and one guest receipt from the same invitation.'),
  revision:text('出现不同授权版本。请选取同一轮授权内的签读和撤权凭证。','Grant revisions differ. Select records for a single grant period.'),
  conflict:text('同一消息存在不同记录。请核对文件来源和签读时间。','Conflicting records for one message. Check the sources and read times.'),
  chronology:text('签读、互加和撤权时间无法对应。请核对两端的原始文件。','The times do not line up. Check the original receipts from both sides.'),
  browser:text('此浏览器无法本地验签。请在支持 Ed25519 的新版浏览器打开原文件。','This browser cannot verify Ed25519 locally. Open the original reader in a recent browser.'),
  read:text('无法读取文件。请从本机重新选择。','The files could not be read. Select them again from this device.')
 })[issue.kind]
 if(!s)s=text('格式或签名未通过。只选取 Link 与 Summit 下载的原始凭证。','Invalid format or signature. Select original Link and Summit receipt files.')
 if(issue.index)s=text('第 '+issue.index+' 份 · ','File '+issue.index+' · ')+s
 if(last)s+=' '+text('本批未加入，下方仍为上次结果。','This batch was not added. The previous report remains below.')
 n.textContent=s
}
function step(parent,good,title,summary){
 const x=box('div',undefined,'step')
 const d=box('div')
 d.append(box('h2',title),box('p',summary))
 const badge=box('span',good?'✓':'…','glyph '+(good?'good':'check'))
 badge.setAttribute('aria-hidden','true')
 x.append(badge,d)
 parent.append(x)
}
function section(parent,title){
 const d=box('details')
 d.append(box('summary',title))
 parent.append(d)
 return d
}
function line(el,label,...items){
 const row=box('div',undefined,'line')
 row.append(box('strong',label))
 for(const x of items)row.append(typeof x==='string'?box('p',x):x)
 el.append(row)
}
function compare(parent,digest){
 const details=section(parent,text('与对方核对整组摘要','Compare the set digest'))
 details.id='comparison'
 details.append(box('p',text('双方各自导入同一组原始凭证，通过已确认的渠道比对 64 位摘要。文件次序和相同副本不影响结果。',
  'Each side should load the same set and compare all 64 characters over a trusted channel. Order and identical copies do not matter.')))
 const code=box('code',digest)
 code.id='digest'
 details.append(code)
 const label=box('label',text('对方提供的整组摘要（选填）','Other party’s set digest (optional)'))
 const input=box('textarea')
 input.id='expected';input.maxLength=160;input.spellcheck=false;input.autocomplete='off'
 const result=box('output')
 result.htmlFor='expected'
 input.addEventListener('input',()=>{
  const v=input.value.trim().toLowerCase(),equal=v===digest
  result.className=equal?'good':'warn'
  result.textContent=!v?'':equal?text('两份摘要相同。','The set digests match.'):
   /^[0-9a-f]{64}$/.test(v)?text('摘要不同。请检查选取的文件。','Mismatch. Check which receipts were selected.'):
   text('请输入完整的 64 位十六进制摘要。','Enter exactly 64 hexadecimal characters.')
 })
 label.append(input);details.append(label,result)
}
function display(){
 const r=last
 $('welcome').hidden=!!r
 view.hidden=!r
 view.replaceChildren()
 if(!r)return
 if(example)view.append(box('p',text('内置样例 · 使用演示密钥，与你的通信无关','Built-in example · Test keys only. No personal records.'),'banner'))
 const cols=box('div',undefined,'columns'),left=box('div'),right=box('div',undefined,'right')
 cols.append(left,right)
 view.append(cols)
 const n=r.entries.length,total=r.transfers.length,one=r.contacts[0]
 const accent=example?text('演示凭证','Sample files'):text('本机核验','Offline check')
 left.append(box('p',accent+'  /  '+n+text(' 份文件',' file'+(n===1?'':'s')),'accent '+(r.complete?'good':'check')))
 left.append(box('h1',r.complete?text('双方记录相符','Both sides match'):
  text('签名通过，仍缺凭证','Signatures verified. More files needed.')))
 const overview=r.complete?
  text('互加、双向签读和双方撤权记录均已对应。','The selected contact, reciprocal reads and both revocations line up.'):
  text('可继续添加同一对联系人的文件。','Add more files for this pair of contacts.')
 left.append(box('p',overview,'summary'))
 const flow=box('div',undefined,'flow')
 left.append(flow)
 const missing=one?.role==='host'?text('加入方','guest'):text('发起方','host')
 step(flow,r.contacts.length===2,text('互加联系人','Contact confirmation')+' · '+r.contacts.length+'/2',
   r.contacts.length===2?text('两端确认了同一次邀请。','Both sides confirmed the same invitation.'):
   one?text('还需'+missing+'的互加凭证。','Add the '+missing+' receipt.'):
   text('需要双方保存的互加凭证。','Add a receipt from each side of the invitation.'))
 const pairLine=text('两端签读','Read evidence')+' · '+r.matched+'/'+total
 const both=r.directions===2&&r.matched===total
 const missingDirection=r.transfers.find(x=>x.paired)
 const reverse=missingDirection?names[missingDirection.to]+' → '+names[missingDirection.from]:''
 step(flow,both,total?pairLine:text('两端签读 · 等待文件','Read evidence · Awaiting files'),both?
  text('两个方向均有发送和接收记录。','Both directions have paired sender and recipient files.'):
  r.matched<total?text('消息明细中标出了每条还缺哪一端。','See message details for the missing sides.'):
  reverse?text('还需 '+reverse+' 的投递和签读。','Add delivery and read files for '+reverse+'.'):
  text('每个方向各需投递凭证和签读凭证。','Add delivery and read files in each direction.'))
 const cut=r.cuts[0]?.side==='link'?'Summit':'Link'
 step(flow,r.cuts.length===2,text('撤销授权','Revocations')+' · '+r.cuts.length+'/2',
  r.cuts.length===2?text('各自的节点已确认撤销所示版本。','Each relay confirmed closure of the recorded revision.'):
  !r.cuts.length?text('需要两端各自的撤权凭证。','Add a revocation from each side.'):
   text('还需 '+cut+' 一侧的撤权凭证。','Add the '+cut+' revocation receipt.'))
 const controls=box('div',undefined,'actions')
 controls.append(trigger(example?text('选择我的凭证','Choose my files'):text('继续添加文件','Add more files'),pick),
   trigger(example?text('退出样例','Exit sample'):text('清空','Clear'),reset))
 left.append(controls)
 if(r.duplicates)left.append(box('p',text('已忽略 '+r.duplicates+' 份重复文件。',r.duplicates+' duplicate file(s) ignored.'),'hint'))
 left.append(box('p',text('核验范围限于这些历史凭证。签读表示客户端确认读取。消息正文、任务执行、独立运营者身份和当前权限均未核验。',
  'Historical files only. A read means a client acknowledged the message. Content, execution, independent ownership and current permission are unverified.'),'hint'))
 const messages=section(right,text('消息明细','Message details')+' · '+total)
 messages.open=!!total&&r.matched<total
 if(!total)messages.append(box('p',text('还没有消息凭证。','No message receipts yet.'),'sub'))
 for(const m of r.transfers){
  const more=[box('code',m.id)]
  const sent=m.senderCheckedAt
  const state=m.paired?text('两端签读相符','Matched read'):m.state==='observer'?text('缺发送端投递凭证','Add sender delivery'):
   m.state==='read'?text('缺接收端签读凭证','Add recipient read'):text('缺已签读的投递凭证','Add a read-state delivery')
  more.push(box('p',state,m.paired?'good':'check'))
  if(sent)more.push(text('发送端查询','Sender check')+' · '+iso(sent))
  if(m.readAt)more.push(text('签读','Read')+' · '+iso(m.readAt))
  if(m.recipientCheckedAt)more.push(text('接收端核对','Recipient check')+' · '+iso(m.recipientCheckedAt))
  if(m.rev)more.push(text('接收端授权版本','Recipient revision')+' · '+m.rev)
  if(m.code)more.push(text('投递核对码','Delivery code'),box('code',m.code))
  line(messages,names[m.from]+' → '+names[m.to],...more)
 }
 const parties=section(right,text('双方地址指纹与授权','Fingerprints & grants'))
 for(const a of r.accounts){
  const c=r.contacts.find(v=>v.side===a.home),g=r.cuts.find(v=>v.side===a.home)
  const rows=[box('code',a.fingerprint)]
  if(c)rows.push(text('互加核对码','Contact code'),box('code',c.code))
  if(g)rows.push(text('已撤销第 '+g.rev+' 版','Revision '+g.rev+' revoked')+' · '+iso(g.at))
  line(parties,names[a.home]+' · SHA-256',...rows)
 }
 const log=section(right,text('逐份核验记录','Verification log')+' · '+r.signatures+text(' 项验签',' checks'))
 log.append(box('p',text('按导入顺序排列。两份文件可能含有相同签名，次数按文件累计。',
  'Import order. Counts include repeated signatures in different files.'),'sub'))
 for(const x of r.entries){
  const label={contact:text('互加','Contact'),cut:text('撤权','Revocation'),out:text('投递','Delivery'),in:text('签读','Read')}[x.type]
  line(log,x.index+' · '+names[x.side]+' · '+label+' · '+x.signatures+text(' 项',' checks'),iso(x.at),...(x.id?[box('code',x.id)]:[]))
 }
 if(!example)compare(right,r.digest)
}
function pick(){if(!pending)file.click()}
function focusOn(node){node.focus({preventScroll:true});window.scrollTo(0,0)}
function reset(){
 if(pending)return
 selected=[];last=null;issue=null;example=false;file.value=''
 display();message()
 $('help').open=false
 focusOn($('choose'))
}
async function loadBatch(files,useSample=false){
 if(pending)return
 pending=true
 $('progress').hidden=false
 $('progress').textContent=text('正在本机核验…','Checking locally…')
 const prior=example||useSample?[]:selected
 try{
  if(!globalThis.crypto?.subtle)throw {kind:'browser'}
  try{
   const key=pins.link.key.replaceAll('-','+').replaceAll('_','/')
   await crypto.subtle.importKey('raw',Uint8Array.from(atob(key),c=>c.charCodeAt(0)),'Ed25519',false,['verify'])
  }catch{throw {kind:'browser'}}
  if(!useSample&&(!files.length||files.length+prior.length>limits.files))throw {kind:'count'}
  const data=useSample?sampleRecords:prior.slice()
  if(!useSample){
   for(let i=0;i<files.length;i++){
    const f=files[i],index=data.length+1
    if(!f.size||f.size>limits.bytes)throw {kind:'size',index}
    let buffer
    try{buffer=await f.arrayBuffer()}catch{throw {kind:'read',index}}
    if(buffer.byteLength!==f.size)throw {kind:'read',index}
    try{data.push(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buffer))}
    catch{throw {kind:'invalid',index}}
   }
  }
  const result=await inspectFolio(data,useSample?sample.pins:pins)
  selected=useSample?[]:result.entries.map(x=>data[x.index-1])
  last=result
  example=useSample
  issue=null
  display()
 }catch(e){
  issue={kind:e.kind,index:e.index}
 }finally{
  pending=false
  $('progress').hidden=true
  message()
  focusOn(issue?$('notice'):view)
 }
}
$('sample').onclick=()=>loadBatch([],true)
$('choose').onclick=pick
file.onchange=()=>{
 const chosen=Array.from(file.files)
 file.value=''
 if(chosen.length)loadBatch(chosen)
}
for(const name of ['dragover','drop'])document.addEventListener(name,e=>{
 e.preventDefault()
 if(pending)return
 if(name==='drop'){
  drag.hidden=true
  loadBatch(Array.from(e.dataTransfer.files))
 }else if([...e.dataTransfer.types].includes('Files'))drag.hidden=false
})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)drag.hidden=true})
window.addEventListener('blur',()=>{drag.hidden=true})
window.addEventListener('pagehide',()=>{if(!pending)reset()})
$('language').onclick=()=>{
 if(pending)return
 english=!english
 document.documentElement.lang=english?'en':'zh-CN'
 document.title=text('Agent Link · 核对通信凭证','Agent Link · Receipt check')
 for(const [node,zh,en] of translated)node.textContent=text(zh,en)
 $('language').textContent=text('EN','中文')
 $('language').setAttribute('aria-label',text('English','中文'))
 $('language').lang=text('en','zh-CN')
 display()
 message()
}
