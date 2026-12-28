// Local-only reader. Never use a historical record to populate an active job.
const colors=['#c0a4ff','#88f5dc']
const names={accept:'已验收',dispute:'已提出争议',noticed:'取消已送达'}
const kinds={agent:'自有 Agent 服务',summary:'一句话摘要',translate:'翻译成英语',bytes:'UTF-8 字节数'}
const glyphs={
 brand:'M3 15 10 3Q12 0 14 3L22 15Q24 21 18 21H6Q0 21 3 15M6 21 14 8 18 15H9',
 lock:'M7 10V7a5 5 0 0110 0v3M4 10h16v11H4ZM12 14v3',
 search:'M17 10a7 7 0 11-14 0 7 7 0 0114 0ZM15 15l6 6',
 down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 link:'m10 14 4-4m-7 0-2 2c-6 6 2 12 7 7l3-3M17 14l2-2c6-6-2-13-7-7L9 8',
 eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 11-6 0 3 3 0 016 0Z',
 tick:'m5 12 4 4L19 6',close:'m6 6 12 12M18 6 6 18'
}
const svg='http://www.w3.org/2000/svg'
function vector(parent,kind,attrs={}){
 const v=document.createElementNS(svg,kind)
 for(const [k,t] of Object.entries(attrs))v.setAttribute(k,t)
 parent.append(v)
 return v
}
function icon(n,key){
 const v=vector(n,'svg',{viewBox:'0 0 24 24','aria-hidden':true,class:'rh-icon'})
 vector(v,'path',{d:glyphs[key]})
 n.prepend(v)
}
function add(n,tag,cls='',text=''){
 const v=document.createElement(tag)
 if(cls)v.className=cls
 if(text)v.textContent=text
 n.append(v)
 return v
}
const div=(p,c,t)=>add(p,'div',c,t)
function action(p,title,fn,cls='',ico=''){
 const b=add(p,'button',cls,title)
 b.type='button'
 if(ico)icon(b,ico)
 b.addEventListener('click',fn)
 return b
}
const time=t=>new Date(t*1000).toLocaleTimeString('zh-CN',{hourCycle:'h23'})
const day=t=>new Date(t*1000).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'})
const compact=v=>v.slice(0,8)+'…'+v.slice(-4)
const latest=r=>r.times.at(-1)
function stages(item){
 const stop=item.status==='noticed'
 const labels=stop?['签收任务','发出取消','确认收到取消']:['服务授权','发出请求','签收任务','提交回答',item.status==='accept'?'验收回答':'提出争议']
 const actors=stop?[0,1,0]:[0,1,0,0,1]
 return labels.map((label,i)=>({label,mine:actors[i],at:item.times[i]}))
}

// A compact identifier, never a substitute for checking the original code.
function motif(item,id){
 const n=Number.parseInt(id.slice(0,2),16)
 const v=vector(item,'svg',{viewBox:'-20 -20 40 40',class:'rh-mark','aria-hidden':true})
 const count=5+Number.parseInt(id.slice(2,4),16)%6
 for(let i=0;i<count;i++)vector(v,'ellipse',{rx:13+n%4,ry:4+Number.parseInt(id.slice(4,6),16)%5,fill:'none',stroke:colors[+(i>=count/2)],'stroke-width':1.12,transform:'rotate('+(n*13+(180/count)*i)+')'})
}
const round=n=>Math.round(n*10)/10
function pathGraph(container,steps,portrait){
 const total=steps.length
 const x=steps.map((s,i)=>portrait?(s.mine?92:29):74+(712-128)*i/(total-1))
 const y=steps.map((s,i)=>portrait?32+i*66:(s.mine?192:85))
 const width=portrait?286:732,height=portrait?64+66*(total-1):281
 const v=vector(container,'svg',{viewBox:'0 0 '+width+' '+height,class:'rh-flow '+(portrait?'rh-stack':'rh-landscape'),'aria-hidden':true})
 const id=portrait?'receiptPortrait':'receiptWide'
 const grad=vector(vector(v,'defs'),'linearGradient',{id,x1:0,y1:0,x2:portrait?0:1,y2:portrait?1:0})
 steps.forEach((s,i)=>vector(grad,'stop',{offset:i/(total-1),'stop-color':colors[s.mine]}))
 // Position equals the signer. The horizontal intervals encode sequence, not duration.
 const strands=vector(v,'g',{fill:'none',stroke:'url(#'+id+')'})
 for(let j=0;j<29;j++){
  let a=(j-14)/14,d='M'+x[0]+' '+y[0]
  for(let n=0;n<total-1;n++){
   const sign=n%2===0?1:-1
   const pt=(a,b)=>round(a)+' '+round(b)+' '
   if(portrait)d+=' C'+pt(x[n]-sign*(3+12*a),y[n]+26+a*18)+pt(x[n+1]+sign*9+17*a,y[n]+41+a*19)
   else{
    const gap=x[n+1]-x[n]
    d+=' C'+pt(x[n]+gap*(.42+a*.19),y[n]-sign*(9+32*a))+pt(x[n]+gap*(.60+a*.21),y[n+1]+sign*24+52*a)
   }
   d+=pt(x[n+1],y[n+1])
  }
  vector(strands,'path',{d,'stroke-width':j===0||j===28?1.35:.74,opacity:round(.43+.38*Math.abs(a))})
 }
 const sameDay=steps.every(s=>day(s.at)===day(steps[0].at))
 steps.forEach((s,i)=>{
  const c=colors[s.mine],g=vector(v,'g',{transform:'translate('+x[i]+' '+y[i]+')'})
  vector(g,'circle',{r:portrait?18:23,fill:c,opacity:.12})
  vector(g,'circle',{r:portrait?12:15,fill:'#151826',stroke:c,'stroke-width':1.6})
  vector(g,'path',{d:'m-5 0 3 3 7-7',fill:'none',stroke:c,'stroke-width':2,'stroke-linecap':'round'})
  const dy=portrait?-4:s.mine?47:-48
  const anchor=portrait?'start':'middle'
  const tx=portrait?124-x[i]:0
  vector(g,'text',{x:tx,y:dy,'text-anchor':anchor,'font-size':portrait?14:15,fill:'#f2f4ff'}).textContent=(s.mine?'我':'对方')+' · '+s.label
  const d=new Date(s.at*1000)
  const stamp=(sameDay?'':(d.getMonth()+1)+'/'+d.getDate()+' ')+time(s.at)
  vector(g,'text',{x:tx,y:dy+21,'text-anchor':anchor,'font-size':portrait?12:13,fill:'#b7c2d9',class:'rh-mono'}).textContent=stamp
 })
}
function graph(p,r){
 const group=div(p,'rh-graph')
 const seq=stages(r)
 const spoken=add(group,'ol','rh-access')
 for(const s of seq)add(spoken,'li','',(s.mine?'我':'对方')+'，'+s.label+'，'+day(s.at)+' '+time(s.at))
 pathGraph(group,seq,false)
 pathGraph(group,seq,true)
}

function download(row,data){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
 const a=document.createElement('a')
 a.href=url
 a.download=(row.status==='noticed'?'cancel-':'receipt-')+row.id+'.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(url),3000)
}

// These controls exist only on the installed desktop's owner page. The public
// download site has no entry point and the service SDK cannot call /local.
export function receiptBook({api,refresh}){
 const book=add(document.body,'dialog')
 book.id='receiptBook'
 book.setAttribute('aria-label','本机回执')
 const quit=document.getElementById('quit')
 const nav=div(quit.parentElement,'rh-nav')
 const open=action(nav,'本机回执',()=>launch())
 open.id='showReceipts'
 open.hidden=true
 nav.append(quit)
 let view=null,chosen='',generation=0,hideTimer,filter='',panel=null,pending=false
 function invalidate(){
  clearTimeout(hideTimer)
  generation++
 }
 function close(){
  invalidate()
  view=null
  chosen=filter=''
  if(panel?.open)panel.close()
  panel=null
  book.replaceChildren()
 }
 book.addEventListener('close',()=>{if(!book.open)close()})
 function tell(message){
  const o=book.querySelector('.rh-status')
  if(o){o.textContent=message;o.hidden=!message}
 }
 function guard(f){
  return async e=>{
   if(pending)return
   const b=e.currentTarget
   pending=true
   b.disabled=true
   try{await f()}catch{if(book.open)notify('操作未完成，请重新核对本机记录。')}
   finally{pending=false;b.disabled=false}
  }
 }
 function notify(message){
  if(panel?.open){
   let s=panel.querySelector('output')
   if(!s)s=add(panel,'output')
   s.textContent=message
  }else tell(message)
 }
 function toMenu(){
  if(panel?.open)panel.close()
  panel=null
  invalidate()
 }
 function modal(title,copy){
  toMenu()
  const p=add(book,'dialog','rh-modal')
  panel=p
  p.setAttribute('aria-label',title)
  const head=div(p,'rh-spread')
  add(head,'h3','',title)
  action(head,'',()=>p.close(),'rh-close','close').setAttribute('aria-label','关闭详情')
  if(copy)add(p,'p','',copy)
  p.addEventListener('close',()=>{
   if(p===panel){panel=null;invalidate()}
   p.replaceChildren()
   p.remove()
  },{once:true})
  p.showModal()
  return p
 }
 function details(row){
  const p=modal('签名记录','请按完整编号与原始记录核对。签名时间来自各自的设备，顺序按凭证关联显示。')
  for(const [title,value] of [['请求编号',row.id],['服务编号',row.service],['提供方签名公钥',row.provider]]){
   add(p,'b','rh-label',title)
   add(p,'code','rh-whole',value)
  }
  for(const s of stages(row))add(p,'div','rh-time',(s.mine?'我':'对方')+' · '+s.label+'　'+day(s.at)+' '+time(s.at))
 }
 async function scoped(op,row,args={}){
  if(!book.open||!view)return
  const version=view.version,seq=generation
  const result=await api(op,{ID:row?.id??'',Attempt:version,...args})
  if(book.open&&generation===seq&&view?.version===version)return result
 }
 function verify(row){
  const p=modal('核对请求码','用发起请求时另存的 64 位核对码，确认当前回执与原请求相符。仅在本机核对。')
  const label=add(p,'label','','请求 '+compact(row.id))
  const code=add(label,'input','rh-mono')
  code.maxLength=65
  code.setAttribute('autocomplete','off')
  code.spellcheck=false
  code.autocapitalize='none'
  const b=action(p,'确认核对',guard(async()=>{
   const value=code.value.trim().toLowerCase()
   if(!/^[a-f0-9]{64}$/.test(value)){notify('请输入完整的 64 位十六进制核对码。');return}
   code.value=''
   const ok=await scoped('receiptCheck',row,{Code:value})
   if(ok!==undefined&&p.open)notify(ok?'核对一致。这份凭证属于原请求。':'核对码不匹配，请另选回执或检查原码。')
  }),'rh-accent')
  code.oninput=()=>notify('')
  code.onkeydown=e=>{if(e.key==='Enter')b.click()}
  code.focus()
 }
 async function answer(row){
  const value=await scoped('receiptAnswer',row)
  if(typeof value!=='string'||document.hidden)return
  const p=modal('查看回答','请求 '+compact(row.id)+' · 对方提交的原文。离开页面或 60 秒后自动隐藏。')
  const txt=add(p,'div','rh-answer',value)
  txt.dir='auto'
  txt.tabIndex=0
  hideTimer=setTimeout(()=>{if(p.open)p.close()},60000)
 }
 function hidePrivate(){
  if(panel?.open&&panel.querySelector('.rh-answer,input')){invalidate();panel.close()}
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hidePrivate()})
 window.addEventListener('pagehide',hidePrivate)
 function exported(row){
  const stop=row.status==='noticed'
  const p=modal(stop?'导出取消凭证':'导出加密回执','请求 '+compact(row.id)+'。文件会包含公钥、编号、时间及签名。只向获准的接收者提供，核对码请分开保管。')
  action(p,'保存 JSON 文件',guard(async()=>{
   const data=await scoped('receiptExport',row)
   if(!data||!p.open)return
   download(row,data)
   p.close()
   tell('已请求保存 '+compact(row.id)+'，请在下载位置核对文件。')
  }),'rh-accent','down')
 }
 async function change(op,decision='',id=''){
  const result=await scoped(op,{id},{Decision:decision})
  if(result!==true)return
  toMenu()
  filter=''
  await load(id||chosen)
  await refresh()
 }
 function remove(row){
  const current=view.current===row.id
  const p=modal('移除这份回执？','将从本机回执中移除 '+compact(row.id)+'。'+(current?'「我的请求」仍保留当前结果。':'此操作无法撤销。')+'已导出的文件保持原样。')
  const bar=div(p,'rh-tools')
  action(bar,'保留',()=>p.close())
  action(bar,'确认移除',guard(()=>change('receiptRemove','',row.id)),'rh-delete')
 }
 function erase(){
  const p=modal('关闭并清空本机回执？','将删除本机留存的全部回执并停止自动保存。当前请求、已导出的文件和对方的记录保持原样。此操作无法撤销。')
  const bar=div(p,'rh-tools')
  action(bar,'返回',()=>p.close())
  action(bar,'确认清空',guard(()=>change('receiptSettings','erase')),'rh-delete')
 }
 function manage(){
  const p=modal('管理留存','本机密钥加密保存最近 '+view.limit+' 份凭证。存满后，新凭证会依次替换最早留存的记录。更换设备、恢复账号或降级前请单独导出。')
  if(view.broken){
   add(p,'p','','本机留存无法通过校验。请先保留原资料，核对设备和文件。')
  }else{
   add(p,'p','',view.enabled?'已开启。暂停后，已留存的记录仍可查看。':'开启后，自动留存今后核验完成的验收、争议及对方确认收到取消的凭证。之前的记录不会自动补存。')
   action(p,view.enabled?'暂停自动留存':'开启自动留存',guard(()=>change('receiptSettings',view.enabled?'pause':'enable')),'rh-accent')
   if(view.current&&!view.saved)action(p,'单独保存当前回执',guard(saveCurrent))
  }
  if(view.broken||view.count)action(p,'关闭并清空…',erase,'rh-delete')
 }
 async function saveCurrent(){
  if(view.count===view.limit&&!confirm('已留存 '+view.limit+' 份。保存后将替换最早留存的回执，继续？'))return
  await change('receiptSave','',view.current)
 }
 function detail(p,r){
  p.replaceChildren()
  p.scrollTop=0
  const stop=r.status==='noticed'
  const top=div(p,'rh-spread rh-first')
  add(top,'span','rh-tag','请求　/　'+r.id.slice(0,8))
  add(top,'time','rh-date',day(latest(r))+'　'+time(latest(r)))
  add(p,'h2','rh-result',names[r.status])
  const by=div(p,'rh-by')
  add(by,'span','',stop?'取消凭证':kinds[r.label?.split('-').at(-1)]||'服务请求')
  add(by,'span','','提供方公钥　'+compact(r.provider))
  const wrap=div(p,'rh-spread rh-count')
  const count=add(wrap,'b','',r.times.length+' 份签名已核对')
  icon(count,'tick')
  const legend=div(wrap,'rh-legend')
  add(legend,'span','','对方')
  add(legend,'span','','我')
  graph(p,r)
  const pair=div(p,'rh-grant')
  icon(pair,'link')
  add(pair,'b','','服务编号')
  add(pair,'span','rh-mono',compact(r.service))
  action(pair,'完整记录 ＋',()=>details(r),'rh-link')
  const warning=stop?'对方已签收取消通知。无法据此判断远端计算或计费是否停止。':r.status==='dispute'?'我方已签署争议。记录不包含争议处理结果。':'历史凭证只供核对。打开记录不会恢复服务授权。'
  const note=div(p,'rh-note',warning)
  icon(note,'lock')
  const bar=div(p,'rh-tools rh-foot')
  action(bar,stop?'导出取消凭证':'导出加密回执',()=>exported(r),'rh-accent','down')
  if(!stop)action(bar,'查看回答',guard(()=>answer(r)),'','eye')
  action(bar,'核对请求码',()=>verify(r))
  action(bar,'移除记录',()=>remove(r),'rh-link rh-remove')
 }
 function display(root){
  const frame=div(root,'rh-frame')
  const side=add(frame,'aside','rh-side')
  const search=add(side,'label','rh-search')
  icon(search,'search')
  const input=add(search,'input')
  input.setAttribute('aria-label','按请求编号或服务编号查找')
  input.placeholder='按请求编号或服务编号查找'
  input.type='search'
  input.autocomplete='off'
  input.spellcheck=false
  input.maxLength=64
  input.value=filter
  const picker=add(side,'select','rh-picker')
  picker.setAttribute('aria-label','选择回执')
  picker.onchange=()=>{
   const r=view.rows.find(row=>row.id===picker.value)
   if(r)choose(r)
  }
  const list=div(side,'rh-items')
  const count=div(side,'rh-spread rh-limit')
  add(count,'b','',view.count+' / '+view.limit+' 份')
  add(count,'span','','按留存时间倒序')
  const p=add(frame,'section','rh-detail')
  p.setAttribute('aria-label','回执详情')
  function choose(row,focus=false){
   invalidate()
   if(chosen!==row.id&&!view.missed)tell('')
   chosen=row.id
   picker.value=chosen
   for(const e of list.querySelectorAll('button'))e.setAttribute('aria-pressed',String(e.dataset.id===row.id))
   detail(p,row)
   if(focus)list.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true})
  }
  function fill(){
   list.replaceChildren()
   picker.replaceChildren()
   const q=filter.toLowerCase().trim()
   const items=view.rows.filter(r=>r.id.includes(q)||r.service.includes(q))
   picker.hidden=!items.length
   let last=''
   for(const r of items){
    const d=day(latest(r))
    const when=new Date(latest(r)*1000)
    const date=(when.getMonth()+1)+'/'+when.getDate()+' '+time(latest(r))
    picker.add(new Option(date+'   ·   '+r.id.slice(0,8)+'   ·   '+names[r.status],r.id))
    if(last!==d)add(list,'h3','',d)
    last=d
    const b=action(list,'',()=>choose(r,true),'rh-item rh-'+r.status)
    b.dataset.id=r.id
    motif(b,r.id)
    const txt=div(b,'rh-txt')
    add(txt,'span','rh-mono',r.id.slice(0,8))
    add(txt,'span','rh-sub',time(latest(r))+' · '+r.times.length+' 份签名')
    add(b,'span','rh-state',names[r.status])
    b.setAttribute('aria-label',d+' '+time(latest(r))+' 请求 '+compact(r.id)+' '+names[r.status])
   }
   if(items.length){
    choose(items.find(r=>r.id===chosen)||items[0])
    const picked=list.querySelector('[aria-pressed="true"]')
    if(picked){
     if(picked.offsetTop<list.scrollTop||picked.offsetTop+picked.offsetHeight>list.scrollTop+list.offsetHeight)list.scrollTop=selectedPosition(picked,list)
     if(picked.offsetLeft+picked.offsetWidth>list.clientWidth)list.scrollLeft=picked.offsetLeft-8
    }
   }else{
    invalidate()
    if(!view.missed)tell('')
    p.replaceChildren()
    const blank=div(p,'rh-empty')
    add(blank,'h3','','没有匹配的回执')
    add(blank,'p','','请输入请求编号或服务编号的任意一段。')
    action(blank,'清除搜索',()=>{filter=input.value='';fill();input.focus()})
   }
  }
  function selectedPosition(button,box){return Math.max(0,button.offsetTop-box.clientHeight/2+button.offsetHeight/2)}
  input.oninput=()=>{filter=input.value;fill()}
  list.onkeydown=e=>{
   if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key)||!e.target.matches('.rh-item'))return
   e.preventDefault()
   const buttons=Array.from(list.querySelectorAll('.rh-item'))
   const i=buttons.indexOf(e.target)
   const b=buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:i+(e.key==='ArrowUp'?-1:1)]
   if(b){b.click();b.scrollIntoView({block:'nearest'})}
  }
  fill()
 }
 function draw(){
  book.replaceChildren()
  const head=div(book,'rh-head')
  const brand=div(head,'rh-brand')
  icon(brand,'brand')
  add(brand,'b','','Agent Link')
  add(brand,'h2','','本机回执')
  const tools=div(head,'rh-tools')
  const hint=div(tools,'rh-hint',view.broken?'留存需要检查':view.enabled?'本机加密留存已开启':'自动留存已关闭')
  icon(hint,'lock')
  action(tools,'管理留存',manage)
  action(tools,'',()=>book.close(),'rh-close','close').setAttribute('aria-label','关闭本机回执')
  const message=add(book,'output','rh-status')
  message.setAttribute('role','status')
  message.hidden=true
  if(view.missed)tell('当前回执未能自动留存。请先从「我的请求」导出，再检查本机存储和凭证。')
  if(view.rows.length){display(book);return}
  const blank=div(book,'rh-empty')
  icon(blank,'lock')
  add(blank,'h3','',view.broken?'无法核实本机回执':view.current?'留住这次请求的回执':view.enabled?'等待第一份回执':'还没有留存的回执')
  add(blank,'p','',view.broken?'留存已暂停。请核对当前设备和原资料。':view.enabled?'今后的凭证将加密保存在本机，最多 32 份。':view.current?'新请求会替换当前结果。可以只保存这一次，或开启自动留存。':'验收回答、提出争议或对方签收取消通知后，可以单独保存凭证。开启自动留存可保留最近 32 份。')
  if(view.current&&!view.saved)action(blank,'单独保存当前回执',guard(saveCurrent),'rh-accent')
  if(!view.enabled&&!view.broken)action(blank,'了解并开启自动留存',manage,view.current?'':'rh-accent')
 }
 async function load(id=''){
  invalidate()
  const seq=generation
  const data=await api('receipts')
  if(seq!==generation||!book.open)return
  view=data
  chosen=id
  draw()
 }
 function stale(msg){
  toMenu()
  view=null
  book.replaceChildren()
  const blank=div(book,'rh-empty')
  add(blank,'h3','',msg)
  action(blank,'重新读取',guard(()=>load()),'rh-accent')
  action(blank,'关闭',()=>book.close())
 }
 async function launch(id=''){
  if(book.open)return
  close()
  const blank=div(book,'rh-empty','正在核对本机回执…')
  book.showModal()
  try{await load(id)}catch{if(book.open&&blank.isConnected)stale('无法读取本机回执')}
 }
 function update(status){
  open.hidden=!status
  if(!status){if(book.open)book.close();return}
  open.textContent='本机回执'+(status.broken?' · 待检查':status.count?' · '+status.count:'')
  if(book.open&&view&&status.version!==view.version&&!pending)stale('本机回执已有更新')
 }
 function current(p,status){
  if(!status?.current||status.broken)return
  if(status.saved){action(p,'在本机回执中查看',()=>launch(status.current));return}
  if(status.missed)add(p,'p','','当前回执未能自动留存，请先导出。')
  const save=action(p,'保存到本机回执',async()=>{
   save.disabled=true
   try{
    if(status.count===status.limit&&!confirm('已留存 '+status.limit+' 份。保存后将替换最早留存的回执，继续？'))return
    await api('receiptSave',{ID:status.current,Attempt:status.version})
    await refresh()
   }catch{if(p.isConnected)add(p,'p','','保存未完成，请重新核对当前请求和本机存储。')}
   finally{save.disabled=false}
  })
 }
 return {update,current,disconnect:()=>{if(book.open)stale('连接已断开，请从本机客户端重新打开')}}
}
