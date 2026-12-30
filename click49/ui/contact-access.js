// Owner operations only. Reuse the desktop's existing confirmation dialog.
export function contactAccess({api,el,run,show,select,dlg,note}){
 const types={host:'仅回复主机连接测试',receipt:'助手 · 只确认收到',bytes:'助手 · 统计文字字节数',summary:'本机模型 · 一句话摘要',translate:'本机模型 · 翻译成英语'}
 const labels={1440:'1 天',10080:'7 天',43200:'30 天',129600:'90 天'}
 const count={5:'5 次',20:'20 次',100:'100 次'}
 const opening='普通聊天不需要开启此项。退出客户端后暂停，重新打开自动恢复。'
 return async function manage(friend){
  const {contacts,paused}=await api('contactLinks')
  const p=show(friend?'长期连接 · @'+friend.name:'管理长期连接')
  if(paused)el(p,'p','本机授权记录未通过核对，全部自动回复已暂停。')
  const rows=friend?contacts.filter(row=>row.card===friend.card):contacts
  for(const row of rows){
   const changed=friend&&friend.epoch!==row.epoch
   el(p,'h3','@'+row.name+' · '+types[row.kind])
   if(row.model)el(p,'p','仅限本机 '+row.model)
   const label=changed?'好友关系已变':row.remaining===0?'次数已用完':!row.active?'当前不可用':'剩余 '+row.remaining+' 次'
   el(p,'p',label+' · '+new Date(row.until*1000).toLocaleString()+' 到期')
   el(p,'p',row.status)
   const stop=el(p,'button','撤销 @'+row.name+' 的授权')
   run(stop,async()=>{
    await api('stopContact',{ID:row.id})
    await manage()
    note('已停止该授权。已发出的消息仍会送达。')
   })
  }
  if(rows.length)el(p,'p',opening)
  if(!friend){
   if(!rows.length&&!paused)el(p,'p','还没有长期连接。在好友卡片选择「长期连接」，只给这位好友授权。')
   return
  }
  if(rows.length||paused)return
  el(p,'p',opening)
  const kind=select(p,'允许本机做什么',types)
  const model=select(p,'仅使用本机的模型',{})
  model.parentElement.hidden=true
  const ttl=select(p,'授权时长',labels)
  const limit=select(p,'最多自动处理',count)
  ttl.value='43200'
  limit.value='20'
  const details=el(p,'p','')
  el(p,'p','仅限当前好友和设备组合。重启后继续，过期或次数用完即停。可在「管理长期连接」随时撤销。')
  const go=el(p,'button','同意并开启')
  go.className='primary'
  let generation=0
  async function change(){
   const n=++generation
   const ai=['summary','translate'].includes(kind.value)
   model.parentElement.hidden=!ai
   model.replaceChildren()
   go.disabled=ai
   details.textContent=ai?'正在检查本机模型…':kind.value==='host'?'对方点「测试连接」时，后台签名确认收到。不会调用模型、读取文件或执行命令。':'仅对「@AI 」开头的新消息自动回复，不调用模型。'
   if(!ai)return
   let choices=[]
   try{choices=await api('models')}catch{}
   if(n!==generation||!p.contains(go))return
   for(const choice of choices)model.add(new Option(choice,choice))
   go.disabled=!choices.length
   details.textContent=go.disabled?'未找到本机模型。请启动 Ollama 或选择固定回复。':'仅把「@AI 」开头的新消息交给所选本机模型，每次最多生成 128 个词元。'
  }
  kind.onchange=change
  await change()
  run(go,async()=>{
   const r=await api('allowContact',{Card:friend.card,Name:friend.name,Epoch:friend.epoch,Kind:kind.value,Model:model.value,Minutes:+ttl.value,Limit:+limit.value})
   await manage(friend)
   note('已开启 · '+labels[ttl.value]+'内最多 '+r.remaining+' 次。')
  })
 }
}

// Only a proof for this exact encrypted line from the registered primary
// counts. Keep the UI responsive while waiting, and never resend on a timer.
export function hostProbe({api,el,show,dlg,run},friend,button){
 run(button,async()=>{
  const p=show('正在测试连接')
  const title=p.querySelector('h2')
  el(p,'small','对端主机　@'+friend.name)
  const subtitle=el(p,'p','对方打开聊天或已允许后台连接回执时，可以确认这次连接。')
  const input={Name:friend.name,Card:friend.card,Epoch:friend.epoch}
  const current=()=>dlg.open&&p.contains(title)
  let test
  try{test=await api('probeHost',input)}
  catch(e){
   if(current()){title.textContent='尚未确认入队';subtitle.textContent=e.message}
   return
  }
  if(!current())return
  title.textContent='已入队，等待对方主机确认'
  const start=Date.now()
  const read=async()=>{
   if(!current())return
   try{
    const {confirmed}=await api('receiptHost',{...input,ID:test.id,Attempt:test.attempt})
    if(!current())return
    if(confirmed){
     title.textContent='对端主机已响应'
     subtitle.textContent='它已解密这次测试消息，回执签名核对通过。'
     el(p,'small','本次核对时间　'+new Date().toLocaleTimeString())
    }else if(Date.now()-start<45000)setTimeout(read,3000)
    else{
     title.textContent='暂未收到对方主机回执'
     subtitle.textContent='对方可能尚未打开聊天。稍后可在聊天记录中查看这条消息的状态。'
    }
   }catch(e){
    if(current()){title.textContent='未确认连接';subtitle.textContent=e.message}
   }
  }
  setTimeout(read,1200)
 })
}
