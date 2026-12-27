// Saving a draft only writes to this device. A save is a separate action and
// may use the last checked conversation while the public relay is offline.
export function draftShelf({q,room,current,api,opts,journal,status,layout,refreshThread,begin,end,blocked,fit}){
 const compose=q('.compose'),message=q('.compose textarea')
 const dock=document.createElement('section')
 dock.className='memo'
 dock.hidden=true
 dock.setAttribute('aria-label','本机加密草稿')
 dock.innerHTML='<span class="pic"><svg viewBox="0 0 84 72" fill="none" aria-hidden="true"><defs><linearGradient id="dn" x1="12" y1="20" x2="61" y2="68" gradientUnits="userSpaceOnUse"><stop stop-color="#FFE7AD"/><stop offset=".57" stop-color="#EDAE58"/><stop offset="1" stop-color="#AE603B"/></linearGradient></defs><path fill="#BD7141" d="M6 29L37 7Q42 4 47 7L78 29V61Q78 66 73 66H11Q6 66 6 61Z"/><path d="M14 13Q14 8 19 8H62Q67 8 67 13V52H14Z" fill="#FFF1CD"/><g stroke="#C09B6B" stroke-width="2.8" stroke-linecap="round"><path d="M24 20H54M24 27H45"/></g><path d="M6 29L43 51L78 29V61Q78 66 73 66H11Q6 66 6 61Z" fill="url(#dn)"/><path d="M7 63L35 45M77 63L50 45" stroke="#9C533A" stroke-opacity=".58" stroke-width="1.8"/><path d="M7 29L40 49Q42 51 45 49L77 29" stroke="#FFF1C4" stroke-width="2"/><path d="M7 62L38 44Q42 42 46 44L77 62Q77 66 73 66H11Q7 66 7 62Z" fill="url(#dn)"/><path d="M7 62L38 44Q42 42 46 44L77 62" stroke="#F7D994"/><circle cx="66" cy="49" r="15.5" fill="#212239" stroke="#FFDE95" stroke-width="2"/><path d="M62 47V44Q62 39.5 66 39.5T70 44V47" stroke="#FFE2A6" stroke-width="2.4"/><rect x="59" y="46" width="14" height="11" rx="2.6" fill="#FFE2A6"/><circle cx="66" cy="51" r="1.6" fill="#302B40"/></svg></span><div class="hint"><strong>本机草稿</strong><i>未发送</i><small></small></div><div class="act"><button type="button">继续写</button><button type="button">删除</button></div>'
 const [load,remove]=dock.querySelectorAll('button')
 remove.setAttribute('aria-label','删除本机草稿')
 const foot=document.createElement('section')
 foot.className='draft-foot'
 const store=document.createElement('button')
 store.type='button'
 store.hidden=true
 store.title='只保存在当前设备，最长 24 小时。Ctrl+S 或 ⌘S'
 const note=q('output')
 note.setAttribute('role','status')
 foot.append(note,store)
 compose.append(foot,dock)
 for(const el of q('.rooms').querySelectorAll('button span')){
  const tag=document.createElement('em')
  tag.className='localnote'
  tag.hidden=true
  el.append(tag)
 }
 let conflict=false
 let draft=null,loaded='',base='',ready=false,version=0,timer
 const untouched=()=>!!loaded&&loaded===draft?.id&&base===message.value
 const dirty=()=>!!message.value&&!untouched()
 function refresh(){
  const working=blocked()
  const writing=message.value.trim().length>0
  const currentVersion=loaded&&loaded===draft?.id
  const bytes=new TextEncoder().encode(message.value).length
  store.hidden=working||!writing||untouched()||!!draft&&!draft.available
  store.textContent=draft?'更新草稿':'保存草稿'
  store.disabled=!ready||bytes>1400
  store.title=!ready?'首次同步后可离线保存':bytes>1400?'不能超过 1400 字节':'只保存在当前设备，最长 24 小时。Ctrl+S 或 ⌘S'
  dock.hidden=working||!draft
  if(!draft)return
  const date=new Date(draft.until*1000)
  const to=date.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
  dock.querySelector('strong').textContent=!draft.available?'设备有变化':currentVersion?untouched()?'本机已保存':'有改动未保存':'本机草稿'
  dock.querySelector('small').textContent=draft.available?'已加密保存至 '+to:'旧草稿无法在当前设备组合下打开'
  load.hidden=!draft.available||!!currentVersion
 }
 function show(record){
  clearTimeout(timer)
  draft=record||null
  current.draft=!!draft
  journal()
  if(draft){
   const soon=Math.max(20,Math.min(86500000,draft.until*1000-Date.now()+20))
   timer=setTimeout(()=>{
    if(!room.open)return
    if(loaded&&!untouched())status('本机保存已到期。编辑中的内容只留在本窗口。')
    else if(untouched()){message.value='';fit();status('本机草稿已到期。')}
    clearSource()
    show(null)
   },soon)
  }
  refresh()
 }
 function clearSource(){loaded='';base=''}
 function sync(record){
  ready=true
  if(loaded&&(!record?.available||record.id!==loaded)){
   if(!record?.available&&record||untouched()){
    message.value='';fit()
   }
   conflict=!!message.value
   status(conflict?'草稿已变更，输入框里保留了本窗口的修改。':record?'草稿已变化，请核对最新版本。':'本机草稿已清除。')
   clearSource()
  }
  show(record)
 }
 function retire(){
  conflict=false
  if(!loaded)return
  clearSource()
  show(null)
 }
 async function edit(op){
  if(blocked()||!room.open)return
  const save=op==='saveDraft',open=op==='openDraft'
  if(save&&(store.hidden||store.disabled)||open&&(!draft?.available||load.hidden))return
  if(!save&&!draft)return
  if(!save&&!open&&!confirm(loaded?'删除本机草稿，并清空正在编辑的这份文字？':'删除这份本机草稿？'))return
  if(open&&dirty()&&!confirm('用这份草稿替换输入框中尚未保存的文字？'))return
  if(save&&draft&&loaded!==draft.id&&!confirm('确认覆盖本机会话中的上一份草稿？'))return
  let recheck=false
  const id=++version
  const text=message.value
  begin()
  status(open?'正在核对好友和设备…':save?'正在加密到本机…':'正在删除本机草稿…')
  try{
   const v=await api(op,{...opts(),DraftID:draft?.id||'',...(save?{Text:text}:{})})
   if(id!==version||!room.open)return
   if(!save&&!open){
    if(loaded)message.value=''
    clearSource();show(null)
    status('已删除本机草稿。')
   }else{
    if(!v.id||open&&(v.id!==draft?.id||typeof v.text!=='string'))throw Error('请重新打开会话核对草稿')
    conflict=false
    base=message.value=open?v.text:text
    loaded=v.id
    show({available:true,id:v.id,until:v.until})
    status(open?'已恢复到输入框。确认后再发送。':'已在本机加密保存，不会自动发送。')
   }
  }catch(e){
   if(id===version&&room.open){
    recheck=e.code==='draft_changed'
    status(recheck?'草稿已变更，正在核对最新版本。':e.message+'。请核对后重试。')
   }
  }finally{
   end()
   if(id===version&&room.open){
    fit();message.focus()
    if(recheck)refreshThread()
   }
  }
 }
 store.onclick=()=>edit('saveDraft')
 load.onclick=()=>edit('openDraft')
 remove.onclick=()=>edit('forgetDraft')
 message.addEventListener('input',()=>{
  if(!message.value)conflict=false
  layout(refresh)
 })
 message.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&!e.isComposing){
   e.preventDefault()
   edit('saveDraft')
  }
 })
 function stop(){
  ++version;clearTimeout(timer);clearSource()
  ready=false;draft=null;dock.hidden=true;store.hidden=true
 }
 function review(){
  return !conflict||confirm('本机草稿在别处有变动。只发送当前输入框中的文字？')
 }
 return {refresh,sync,retire,stop,dirty,review,source:()=>loaded}
}
