// Browser-only view. Keep the signed files in memory only until cleared.
// Never derive a relay URL, link, selector, HTML or action from a document.
const $=id=>document.getElementById(id)
const app=$('app'),picker=$('files'),intake=$('intake'),result=$('result'),activity=$('activity')
let epoch=0,dragging=0,held=[],adding=false
function choose(append=false){
 adding=append
 picker.click()
}
const make=(tag,text,cls)=>{
 const el=document.createElement(tag)
 if(text!==undefined)el.textContent=text
 if(cls)el.className=cls
 return el
}
function action(title,fn,cls=''){
 const b=make('button',title,cls)
 b.type='button'
 b.addEventListener('click',fn)
 return b
}
function title(text){
 const h=make('h2',text)
 h.id='verdict'
 h.tabIndex=-1
 return h
}
function display(reading){
 activity.textContent=''
 app.classList.toggle('reading',reading)
 result.hidden=!reading
 intake.hidden=reading
 $('help').open=false
 window.scrollTo({top:0,behavior:'instant'})
 if(reading)$('verdict').focus({preventScroll:true})
 else $('heading').focus({preventScroll:true})
}
function clear(){
 epoch++
 held=[]
 adding=false
 picker.value=''
 result.replaceChildren()
 display(false)
}
const failMessages={
 invalid:'请使用原始的会话或问答 JSON。文件有改动、签名无效、节点不受支持或选错文件时，无法核验。',
 mixed:'两份会话凭证或来自其他会话的问答不能合并。请只选择同一段对话的凭证。',
 'need-owner':'多份问答需要一份对应的会话凭证。也可以先单独选择一份问答。',
 duplicate:'同一轮只选一份问答凭证。若有多个版本，优先选择签收后保存的那份。',
 unsupported:'此环境不能核验 Ed25519 签名。请使用新版浏览器，从官网 HTTPS 页面或下载的离线文件重新打开。',
 limit:'一次选 1 至 4 个 JSON 文件。会话凭证最多 76,000 字节，提问方合并凭证 32,000 字节，单轮 8,000 字节。',
 io:'无法读取完整文件。请确认文件仍在设备上，重新选择。'
}
function failure(reason){
 held=[]
 result.replaceChildren(title('这次未能核验'),make('p',failMessages[reason]||failMessages.invalid),
  make('p','本次选择未保留，请重新选择整组文件。','minor'),
  action('重新选择文件',()=>choose()),action('返回首页',clear,'plain'))
 display(true)
}
function facts(name,entries){
 const s=make('details',undefined,'audit'),dl=make('dl')
 for(const [label,value] of entries){
  const cell=make('dd')
  cell.append(make('code',value))
  dl.append(make('dt',label),cell)
 }
 s.append(make('summary',name),dl)
 return s
}
function labelTime(seconds){
 return new Date(seconds*1000).toISOString().replace('T',' ').replace('.000Z',' UTC')
}
const fields=t=>[['邀请编号',t.booking],['问题编号',t.request],['回答编号',t.answer],
 ['问题加密摘要',t.questionTag],['回答加密摘要',t.answerTag]]
function single(v){
 const a=v.answer
 result.append(title('问答已匹配'),
  make('p','核对了提问方和两个节点的 4 个签名，确认这条问题与回答相互对应。'),
  make('p',a.readCode?'节点记录了签收码。加入服务方的会话凭证，可确认属于哪一轮签收。':
   '核对时尚无签收码。若本轮仍有效，回到 Messenger 刷新签收，再保存新凭证。','warning'),
  facts('查看编号与签收码',[['核对时间',labelTime(a.checkedAt)],...fields(a),['本轮签收码',a.readCode||'暂缺']]))
}
function rounds(c){
 const list=make('ol',undefined,'turns')
 c.turns.forEach((t,i)=>{
  const ok=!!t.review?.readCode
  const li=make('li',undefined,ok?'matched':'waiting')
  const text=make('div')
  text.append(make('div',ok?'双方签收码一致':t.review?'问答匹配，缺签收码':'待补问答凭证','state'))
  const explanation=t.review&&!ok?'请补充签收后保存的问答凭证。':labelTime(t.confirmedAt)
  text.append(make('p',explanation,'minor'))
  const num=make('span',String(i+1).padStart(2,'0'),'no')
  num.setAttribute('aria-label','第 '+(i+1)+' 轮')
  li.append(num,text)
  list.append(li)
 })
 if(c.turns.length)result.append(list)
}
function comparison(c){
 const initial=$('verdict').textContent
 const reset=()=>{
  $('verdict').textContent=initial
  $('verdict').classList.remove('alert')
 }
 const s=make('section',undefined,'comparison'),code=make('code',c.code)
 const input=make('input'),label=make('label','已有核对码？可在这里比对')
 input.type='text'
 input.placeholder='从可信渠道获取的 64 位核对码'
 input.autocomplete='off'
 input.autocapitalize='off'
 input.spellcheck=false
 input.maxLength=512
 input.id='expected'
 label.htmlFor='expected'
 const output=make('div','','output')
 output.setAttribute('role','status')
 const copy=make('div','','minor')
 copy.setAttribute('role','status')
 const button=action('复制核对码',async()=>{
  try{
   await navigator.clipboard.writeText(c.code)
   copy.textContent='已复制这段会话的核对码。'
  }catch{
   if(!s.isConnected)return
   const selection=window.getSelection()
   selection.selectAllChildren(code)
   copy.textContent='请手动复制上方选中的完整核对码。'
  }
 },'copied')
 const compare=()=>{
  const given=input.value.trim().toLowerCase()
  const valid=/^[0-9a-f]{64}$/.test(given)
  const same=valid&&given===c.code
  reset()
  if(valid&&!same){$('verdict').textContent='会话核对码不同';$('verdict').classList.add('alert')}
  output.classList.toggle('alert',!same)
  output.textContent=!valid?'请输入完整的 64 位十六进制核对码。':same?'核对码一致。确认你拿到的核对码来自可信渠道。':'核对码不同。请先确认会话和文件来源。'
  input.setAttribute('aria-invalid',String(!same))
 }
 input.addEventListener('input',()=>{reset();output.textContent='';input.removeAttribute('aria-invalid')})
 input.addEventListener('keydown',e=>{if(e.key==='Enter')compare()})
 s.append(make('h3','会话核对码'),code,button,copy,label,
  make('p','请在另一个可信渠道向对方确认核对码。直接复制本页的值无法确认文件来源。'),
  input,action('比对完整核对码',compare),output)
 return s
}
function renderRequester(v){
 const all=v.checked===v.approved
 result.append(title(all?'提问方凭证已收齐':'提问方凭证有效'))
 const summary=make('p',undefined,'tally')
 summary.append(make('b','前 '+v.checked+' / '+v.approved+' 轮已核对'),'　·　'+v.signatures+' 个签名有效')
 result.append(summary,make('p','每轮的邀请、问题、回复与签收码已连起来。加入服务方的会话凭证，才能确认结束状态并逐轮比对。'))
 result.append(facts('查看会话编号',[['会话编号',v.session]]))
 for(const [i,r] of v.reviews.entries())result.append(facts('第 '+(i+1)+' 轮 · 已取得签收码',
  [['核对时间',labelTime(r.checkedAt)],...fields(r),['本轮签收码',r.readCode]]))
}
function conversation(c){
 const stopped=c.state==='stopped'
 result.append(title(stopped?'会话提前结束':c.paired?'双方逐轮匹配':'会话凭证有效'))
 const verified=make('p',undefined,'tally')
 verified.append(make('b',c.confirmed+' / '+c.approved+' 轮已签收'),'　·　'+c.signatures+' 个签名有效')
 result.append(verified)
 if(stopped)result.append(make('p',c.confirmed?'只核验双方完成签收的轮次。其余轮次未计入。':'服务方封存时没有已确认的问答。不能据此推断发生过对话。','warning'))
 if(c.confirmed)result.append(make('p',c.checked===0?'已核对服务方保存的签收记录。逐轮比对还需提问方的凭证。':
  '双方记录已对上 '+c.matched+' / '+c.confirmed+' 轮。核对码可另行比对。'))
 rounds(c)
 comparisonAtEnd(c)
}
function comparisonAtEnd(c){
 result.append(comparison(c),facts('查看会话编号与时间',[['会话编号',c.session],['本地会话编号',c.operatorId],['原授权截止',labelTime(c.until)]]))
 for(const [i,t]of c.turns.entries()){
  const details=[['确认时间',labelTime(t.confirmedAt)],...fields(t),['服务方签收码',t.code],['问答凭证签收码',t.review?t.review.readCode||'记录时尚无签收码':'尚未提供']]
  result.append(facts('第 '+(i+1)+' 轮的核对依据',details))
 }
}
function show(v,demo,docs){
 held=demo?[]:docs
 const stamp=make('div',undefined,'stamp')
 stamp.append(make('b',v.kind==='answer'?'单轮问答':v.kind==='requester'?'提问方凭证':'整段会话'),make('span',demo?'公开样例 · 非你的记录':'本机核验'))
 result.replaceChildren(stamp)
 if(v.kind==='answer')single(v)
 else if(v.kind==='requester')renderRequester(v)
 else conversation(v)
 const {requester,owner}=v.answer||v
 result.append(facts('核对双方公开地址',[['提问方',requester],['服务方',owner]]),
   make('p','只核对当时的通信记录。真实身份、模型来源和回答准确性需另行判断。','minor resultinfo'))
 const footer=make('div',undefined,'footer')
 if(!demo&&(v.kind!=='conversation'||v.checked<v.confirmed)){
  footer.append(action(v.kind!=='conversation'?'加入会话凭证':'补充问答凭证',()=>choose(true)))
 }
 footer.append(action(demo?'选择自己的凭证':v.paired?'核对其他文件':'重新选文件',()=>choose(),footer.childElementCount?'plain':''),
  action(demo?'退出样例':'清空并返回',clear,'light'))
 result.append(footer)
 display(true)
}
async function processFiles(files,demo=false,append=false){
 const ticket=++epoch
 const previous=append?held:[]
 held=[]
 adding=false
 picker.value=''
 result.replaceChildren()
 result.hidden=true
 intake.hidden=false
 app.classList.remove('reading')
 activity.textContent='正在本机核对签名…'
 try{
  if(!demo&&(!files.length||previous.length+files.length>4||files.some(f=>!f.size||f.size>76000)))throw new EvidenceError('limit')
  let docs
  try{
   docs=demo?[example]:await Promise.all(files.map(async f=>new Uint8Array(await f.arrayBuffer())))
  }catch{throw new EvidenceError('io')}
  if(epoch!==ticket)return
  docs=[...previous,...docs]
  const v=await inspectConversation(docs,{pins})
  if(epoch===ticket)show(v,demo,docs)
 }catch(e){if(epoch===ticket)failure(e instanceof EvidenceError?e.reason:'invalid')}
}
$('open').addEventListener('click',()=>choose())
$('example').addEventListener('click',()=>processFiles([],true))
picker.addEventListener('change',()=>{if(picker.files.length)processFiles([...picker.files],false,adding)})
function stopDrag(){app.classList.remove('drag');dragging=0}
document.addEventListener('dragover',e=>{e.preventDefault()})
document.addEventListener('dragenter',e=>{
 e.preventDefault()
 if(e.dataTransfer.types.includes('Files')){dragging++;app.classList.add('drag')}
})
document.addEventListener('dragleave',()=>{if(--dragging<=0)stopDrag()})
document.addEventListener('drop',e=>{
 e.preventDefault()
 stopDrag()
 if(e.dataTransfer.types.includes('Files'))processFiles([...e.dataTransfer.files])
})
picker.addEventListener('cancel',()=>{adding=false})
window.addEventListener('pagehide',clear)
window.addEventListener('blur',stopDrag)
$('open').disabled=false
$('example').disabled=false
activity.textContent=''
