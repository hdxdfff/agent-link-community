// The only persistent files are the ones the user already has. A selection
// is fully checked before it can replace any displayed evidence.
const el=id=>document.getElementById(id)
let english=!/^zh/i.test(navigator.language)
let generation=0,entries=[],fromDemo=false,busy=false,issue=null
const t=(cn,en)=>english?en:cn
const encoder=new TextEncoder()
const time=s=>new Date(s*1000).toISOString().replace('T',' ').replace('.000Z',' UTC')
const node=(name,text='',style='')=>{
 const e=document.createElement(name)
 if(style)e.className=style
 if(text)e.textContent=text
 return e
}
function button(id,label,style,click){
 const b=node('button',label,style)
 b.type='button'
 b.id=id
 b.addEventListener('click',click)
 return b
}
function more(label,...body){
 const detail=node('details')
 detail.append(node('summary',label),...body)
 return detail
}
const title=role=>role==='request'?t('请求方','Requester'):t('回复方','Responder')
const entriesByRole=role=>entries.find(x=>x.side.role===role)?.side
const word=(key,cn,en)=>el(key).textContent=t(cn,en)
function labels(){
 document.documentElement.lang=t('zh-CN','en')
 word('device','离线核验','Offline')
 const lang=el('lang')
 lang.textContent=t('EN','中文')
 lang.lang=t('en','zh-CN')
 lang.setAttribute('aria-label',t('Switch to English','切换到中文'))
 word('title','核对请求与回复','Match a request to its reply')
 document.title=el('title').textContent+' · Agent Link'
 word('introTag','双向通信凭证','Two-way message receipts')
 word('askLabel','请求','Ask')
 word('replyLabel','回复','Reply')
 word('hint','选择 Agent Link 的 .exchange.json 文件。','Choose Agent Link .exchange.json files.')
 word('explain','一份可验签，两份可核对同一次往返。','Verify one file, or see if both match.')
 word('select','选择凭证文件','Choose receipt files')
 word('try','用公开样例试试','Try the public example')
 word('private','仅在此设备核验，文件不会上传','On this device only. No file uploads.')
 word('where','在哪里找到凭证？','Where are the receipts?')
 word('loading','正在本机核验签名…','Checking signatures on this device…')
 el('steps').replaceChildren(
  node('p',t('向对方索取同一笔往返的另一份凭证。可一次选择两份，也可分开添加。','Ask your contact for their copy of the same exchange. Choose the two files together or one at a time.')),
  node('p',t('使用 5.17 或更新版 Python 工具进行自测时，加上 --with-exchange。输出目录中会有这两份文件。','Add --with-exchange to a self-test in Python SDK 5.17 or newer. The output directory contains both files.')),
  node('p','request.exchange.json\nresult.exchange.json','key'),
  node('p',t('普通 .receipt.json 只能核对单条消息的投递。无需重新发送已有请求。请勿选择身份文件、口令或密钥。','A .receipt.json file can only verify one delivery. Do not repeat a request to obtain new evidence. Never select an identity, password or key file.')),
  node('p',t('本页只信任内置的 Link 与 Summit 中继公钥。关闭页面或清空记录即可移除本页显示的文件数据。','This page trusts only the embedded Link and Summit relay keys. Clear the view or close the page to remove file data from it.')))
}

function problem(cn,en){
 issue=[cn,en]
 const alert=el('alert')
 alert.hidden=false
 alert.textContent=t(cn,en)
 alert.focus()
}
function noIssue(){
 issue=null
 el('alert').hidden=true
 el('alert').replaceChildren()
}
function switchBusy(state){
 busy=state
 el('loading').hidden=!busy
 for(const id of ['choose','sample','add','lang'])if(el(id))el(id).disabled=busy
}
function clear(focus=true){
 generation++
 entries=[]
 fromDemo=false
 el('files').value=''
 el('help').open=false
 switchBusy(false)
 noIssue()
 draw()
 if(focus)el('choose').focus({preventScroll:true})
 window.scrollTo(0,0)
}
function pick(){if(!busy)el('files').click()}

async function load(files,demo=false){
 if(busy||!files.length)return
 const ticket=++generation
 noIssue()
 // A replacement attempt must not leave the previous code confirmation visible.
 if(entries.length)draw()
 if(files.length>2||entries.length+files.length>2){
  problem('一次只核对一笔往返。请先清空记录，或只选缺少的那一份。','Check one exchange at a time. Clear the view or choose just the missing file.')
  return
 }
 switchBusy(true)
 let candidates=entries.slice()
 try{
  for(const file of files){
   if(!demo&&(file.size<2||file.size>24576)){
    problem('每份凭证需小于或等于 24 KiB。请选择原始的 .exchange.json 文件。','Use original .exchange.json files of up to 24 KiB each.')
    return
   }
   const bytes=demo?encoder.encode(file):new Uint8Array(await file.arrayBuffer())
   if(ticket!==generation)return
   const side=await verifyExchangeSide(bytes,{pins})
   if(ticket!==generation)return
   if(candidates.length){
    const prior=candidates[0].side
    if(prior.code!==side.code){
     problem('两份文件来自不同往返。请核对两边的请求编号，再选择同一笔的另一份。','These are different exchanges. Compare request IDs and choose the other side of the same exchange.')
     return
    }
    if(prior.role===side.role){
     problem('两份都来自'+(prior.role==='request'?'请求方':'回复方')+'。请选另一方的文件。','Both files are from the '+(prior.role==='request'?'requester':'responder')+'. Choose the other participant’s file.')
     return
    }
   }
   candidates.push({bytes,side})
  }
  const code=candidates[0].side.code
  if(candidates.length===2){
   // This enforces structural agreement only. The external code check is
   // intentionally a separate explicit action with a user-provided value.
   await verifyExchange(candidates[0].bytes,candidates[1].bytes,code,{pins,requireClosed:false})
  }
  if(ticket!==generation)return
  entries=candidates
  fromDemo=demo
  draw()
  el('help').open=false
  el('record').focus({preventScroll:true})
  window.scrollTo(0,0)
 }catch(e){
  if(ticket!==generation)return
  if(e?.name==='NotSupportedError'||!globalThis.crypto?.subtle)
   problem('此浏览器不支持所需的 Ed25519 验签。请用新版浏览器或用开发包在本机核验。','This browser cannot verify Ed25519. Use an up-to-date browser or the offline developer kit.')
  else
   problem('未能核验新文件。请确认格式为 .exchange.json，文件完整，并来自 Link 与 Summit。','Could not verify the new file. Choose an intact .exchange.json record from Link and Summit.')
 }finally{
  if(ticket===generation)switchBusy(false)
 }
}

function receiptRow(role){
 const s=entriesByRole(role),row=node('div','','slip')
 const top=node('div','','fileTitle')
 top.append(node('strong',title(role)),node('span',s?t('签名有效','Signatures valid'):t('待添加','Missing'),s?'':'waiting'))
 row.append(top)
 if(!s){
  row.append(node('p',role+'.exchange.json','stamp'))
 }else{
  const closed=s.closedAt!==null
  const req=role==='request'
  const data=node('div','','leg')
  const short=(req?s.requestId:s.resultId).slice(0,8)
  data.append(node('code',(req?t('请求','Request'):t('回复','Reply'))+' #'+short),
    node('span',closed?t('授权已关闭','Grant closed'):t('未附关闭记录','Closure absent'),closed?'':'warn'))
  row.append(data,node('p',t('已读 ','Read ')+time(req?s.requestReadAt:s.resultReadAt),'stamp'))
 }
 return row
}

function facts(s){
 const list=node('dl')
 const item=(name,value)=>{
  list.append(node('dt',name),node('dd',value,'key'))
 }
 item(t('请求编号','Request ID'),s.requestId)
 item(t('请求已读','Request acknowledged'),time(s.requestReadAt))
 item(t('回复编号','Reply ID'),s.resultId)
 item(t('回复已读','Reply acknowledged'),time(s.resultReadAt))
 const history=node('dl')
 for(const row of entries){
  const a=row.side
  history.append(node('dt',title(a.role)+' · '+t('授权版本 ','Grant revision ')+a.revision),
   node('dd',t('中继核对时间 ','Observed ')+time(a.observedAt),'key'))
  if(a.closedAt!==null)
   history.append(node('dt',t('授权版本 ','Grant revision ')+(a.revision+1)+' · '+t('权限为零','Zero permissions')),node('dd',time(a.closedAt),'key'))
 }
 const identities=node('dl')
 for(const [label,fp] of [[title('request'),s.requesterFingerprint],[title('result'),s.responderFingerprint]]){
  identities.append(node('dt',label),node('dd',fp,'key'))
 }
 return [more(t('请求、回复与已读时间','IDs and read times'),list),
  more(t('双方身份指纹','Agent fingerprints'),identities,node('p',t('请用可信渠道核对完整指纹。指纹由通信地址生成，不能用作收件地址。','Confirm full fingerprints through a trusted channel. A fingerprint identifies an address but cannot receive messages.'))),
  more(t('各端授权与关闭记录','Grant history'),history,node('p',t('仅说明中继签名时的历史状态。没有关闭记录时，不能推断授权仍然有效。','These are signed observations in the past. Missing closure records do not imply current permission.')))]
}

function comparePanel(code,publicSample){
 const box=node('div','','pairCode')
 const top=node('div','','fileTitle')
 const panel=node('code','','readout')
 panel.id='comparison'
 panel.append(node('span',code.slice(0,32)),node('span',code.slice(32)))
 const copy=button('copy',t('复制','Copy'),'minor',async()=>{
  try{
   await navigator.clipboard.writeText(code)
   copy.textContent=t('已复制','Copied')
  }catch{
   const sel=window.getSelection()
   const r=document.createRange()
   r.selectNodeContents(panel)
   sel.removeAllRanges()
   sel.addRange(r)
   copy.textContent=t('已选中，请复制','Selected. Copy now')
  }
 })
 top.append(node('strong',t('往返核对码','Comparison code')),copy)
 box.append(top,panel)
 const words=node('p',publicSample?
   t('这是公开样例的核对码。可用它了解比对步骤。','This is the public example code. You can use it to try the comparison.'):
   t('请从另一个可信渠道向对方索取完整核对码。复制本页的码填入下方不能确认对方身份。','Obtain the full code from your contact through another trusted channel. Pasting this page’s code cannot identify your contact.'),'hint')
 const d=node('details','','compare')
 d.append(node('summary',t('有对方的核对码？','Have the other code?')),words)
 const form=node('form')
 const label=node('label',t('对方提供的 64 位核对码','64 characters from your contact'))
 label.htmlFor='expected'
 const input=node('textarea')
 input.rows=3
 input.wrap='soft'
 input.id='expected'
 input.autocomplete='off'
 input.autocapitalize='none'
 input.spellcheck=false
 input.setAttribute('aria-describedby','matchResult')
 input.setAttribute('enterkeyhint','done')
 input.placeholder=t('粘贴完整核对码','Paste the full code')
 const msg=node('div')
 msg.id='matchResult'
 msg.setAttribute('role','status')
 const btn=node('button',t('比对完整核对码','Compare codes'),'start')
 btn.id='match'
 btn.type='submit'
 form.addEventListener('submit',e=>{
  e.preventDefault()
  const value=input.value.trim().replace(/^([0-9a-f]{32})\r?\n([0-9a-f]{32})$/,'$1$2')
  const valid=/^[0-9a-f]{64}$/.test(value)
  const matched=valid&&value===code
  msg.className=matched?'notice good':'notice'
  msg.textContent=matched?
    (publicSample?t('样例核对码一致。','Example code matches.'):t('输入的核对码一致。仅当来源可信时，这一步才有独立核对的意义。','The code matches. Only a separately trusted source provides independent confirmation.')):
    (valid?t('核对码不同。请向对方核实原始文件和消息编号。','Codes differ. Confirm the original files and message IDs.'):
           t('请填写完整的 64 位小写十六进制核对码。','Enter exactly 64 lowercase hexadecimal characters.'))
 })
 input.addEventListener('input',()=>{msg.textContent='';msg.className=''})
 input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();form.requestSubmit()}
 })
 form.append(label,input,btn,msg)
 d.append(form)
 return [box,d]
}

function draw(){
 const area=el('record')
 area.replaceChildren()
 el('intro').hidden=entries.length!==0
 area.hidden=entries.length===0
 if(!entries.length)return
 const s=entries[0].side,two=entries.length===2,publicSample=s.code===sampleCode
 const closed=entries.filter(x=>x.side.closedAt!==null).length
 const total=entries.reduce((a,x)=>a+x.side.signatures,0)
 const hero=node('div','','heroStatus')
 hero.append(node('span',publicSample?t('公开样例 · 项目方自测','Public example · self-test'):
  t('本机文件','Local files')+' · '+entries.length+' / 2',publicSample?'demo':''),
  button('clear',t('清空','Clear'),'reset',()=>clear()))
 const heading=node('h2',two?t('两份凭证对应同一次往返','Both records match one exchange'):
   t('一份凭证已验签','One record verified'))
 const caption=two?
  (closed===2?t('两个中继均确认，这条回复对应原请求。','Both relays link this reply to the original request.'):
              t('请求与回复均已读。关闭记录 '+closed+' / 2 份。','Both reads match. Grant closures recorded on '+closed+' of 2 sides.')):
  t('双中继已确认请求与回复的关联。还需另一方的文件才能比对双方记录。','Both relays link the messages. Add the other file to compare both participants’ records.')
 area.append(hero,heading,node('p',caption,'context'))
 if(publicSample)area.append(node('p',t('样例的两个端点由项目方控制。','Both ends of this example were operated by one maintainer.'),'sampleText'))
 const card=node('div','','panel')
 card.append(receiptRow('request'),receiptRow('result'))
 area.append(card)
 if(!two){
  const need=s.role==='request'?'result':'request'
  const text=t('添加'+title(need)+'凭证',need==='request'?'Add requester file':'Add responder file')
  area.append(button('add',text,'start land',pick))
 }
 const details=more(t(total+' 个签名如何组成？','What do the '+total+' signatures cover?'),
    node('p',t('每份有 4 个签名确认该方发出的消息已读，另 4 个签名确认两端中继核对了原请求和对应回复。每份附加的关闭记录还有 2 个签名。',
      'Each record has 4 signatures for the outgoing read and 4 for the cross-relay check of the parent request and result. Each optional grant closure adds 2 signatures.')))
 area.append(...comparePanel(s.code,publicSample),details,...facts(s))
 area.append(node('p',t('这里只核验历史通信。无法据此确认正文、执行结果是否正确，或两端是否由不同机构运营。','Historical messaging only. Validation cannot prove message contents, correct execution or independent operation.'),'hint'))
 if(fromDemo)area.append(button('mine',t('选择自己的文件','Choose your own files'),'start',()=>{clear(false);pick()}))
 area.append(button('back',t('清空并返回','Clear and return'),'reset',()=>clear()))
}

el('lang').addEventListener('click',()=>{
 english=!english
 labels()
 draw()
 if(issue)el('alert').textContent=t(...issue)
})
el('choose').addEventListener('click',pick)
el('sample').addEventListener('click',()=>load(examples,true))
el('files').addEventListener('change',e=>{
 const batch=Array.from(e.target.files)
 e.target.value=''
 load(batch)
})
window.addEventListener('dragover',e=>{
 e.preventDefault()
 if(e.dataTransfer.types.includes('Files'))document.body.classList.add('dragging')
})
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('dragging')})
window.addEventListener('drop',e=>{
 e.preventDefault()
 document.body.classList.remove('dragging')
 load(Array.from(e.dataTransfer.files))
})
window.addEventListener('pagehide',()=>clear(false))
labels()
clear(false)
