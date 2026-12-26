import {draw} from './art.js'
export function view(user,friends,current){
 const room=document.createElement('dialog')
 room.id='room'
 room.innerHTML='<aside><div class="emblem"><i></i> AGENT LINK　/　5.1</div><canvas width="720" height="420"></canvas><h2></h2><p>仅在你的授权设备上同步</p><small>加密对话</small><input aria-label="筛选联系人" placeholder="筛选联系人"><div class="rooms"></div><button id="back">返回联系人</button></aside><section class="thread"><div class="headbar"><strong></strong><select aria-label="选择好友"></select><span class="chip">◇　端到端加密</span><button aria-label="关闭聊天">×</button></div><div class="lines" role="log"></div><div class="compose"><div><textarea rows="1" aria-label="消息正文" placeholder="写消息，不会自动调用模型"></textarea><button class="primary">发送　↑</button></div><output>仅保存最近 7 天的密文，最多 100 条。</output></div></section>'
 const q=s=>room.querySelector(s)
 q('h2').textContent='@'+user
 draw(q('canvas'))
 q('strong').textContent='@'+current.name
 for(const f of friends){
  const btn=document.createElement('button');btn.textContent='@'+f.name
  btn.setAttribute('aria-pressed',String(f===current));q('.rooms').append(btn)
  q('select').add(new Option('@'+f.name,f.name,false,f===current))
 }
 const close=()=>room.close()
 q('.headbar button').onclick=q('#back').onclick=close
 document.body.append(room);room.showModal()
 return {room,q}
}
export function paint(q,rows){
 const list=q('.lines'),bottom=list.scrollHeight-list.scrollTop-list.clientHeight<40
 list.replaceChildren()
 const mark=document.createElement('p')
 mark.textContent=rows.length?'双方签名身份已核对　·　仅显示本设备可解密的消息':'还没有本设备可读的消息。发一句问候吧。'
 list.append(mark)
 for(const row of rows){
  const el=document.createElement('div');el.className='bubble'+(row.mine?' own':'')
  const text=document.createElement('p');text.textContent=row.text
  const time=document.createElement('time')
  time.textContent=new Date(row.at*1000).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})+(row.mine?' · 已入队':' · 已验签')
  el.append(text,time);list.append(el)
 }
 if(bottom)list.scrollTop=list.scrollHeight
}
