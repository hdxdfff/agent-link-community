import {draw} from './art.js'
const labels={opened:'对端已解密',shown:'对端已显示'}
const hints={opened:'对方设备确认解密成功',shown:'对方设备确认消息已出现在前台会话中，不代表有人阅读'}
function glyph(c,f){
 const s=f.card.split('.')[1],g=c.getContext('2d')
 const hue=Array.from(s).reduce((x,ch)=>(x*37+ch.charCodeAt(0))%360,0)
 g.translate(40,40)
 const grad=g.createLinearGradient(-36,-28,30,32)
 grad.addColorStop(0,'hsl('+hue+',85%,81%)')
 grad.addColorStop(1,'hsl('+((hue+70)%360)+',81%,58%)')
 g.fillStyle=grad;g.beginPath();g.arc(0,0,39,0,Math.PI*2);g.fill()
 g.strokeStyle='#081029';g.lineWidth=2.3
 for(let j=0;j<6;j++){
  g.rotate(Math.PI/6)
  g.beginPath()
  g.ellipse(0,-4,10+s.charCodeAt(j)%4,20+s.charCodeAt(j+10)%6,0,0,Math.PI*2)
  g.stroke()
 }
}
export function view(user,friends,current){
 const room=document.createElement('dialog')
 room.id='room'
 room.innerHTML='<aside><div class="emblem"><i></i> AGENT LINK　/　5.2</div><canvas class="orbit" width="720" height="420"></canvas><h2></h2><div class="me">我的账号</div><label><span>加密会话</span><input aria-label="筛选联系人" placeholder="筛选联系人" autocomplete="off"></label><div class="rooms"></div><button id="back">←　返回联系人</button></aside><section class="thread"><div class="headbar"><button class="peer" title="核对对方的公钥"><canvas width="80" height="80"></canvas><strong></strong></button><select aria-label="选择好友"></select><span class="chip">连接中</span><button class="dismiss" aria-label="关闭聊天">×</button></div><div class="lines" role="log"></div><div class="compose"><div><textarea autocomplete="off" spellcheck="false" autocorrect="off" rows="1" aria-label="消息正文" placeholder="写消息，或用 @AI 联系已授权的助手"></textarea><button class="primary">发送　↑</button></div><output>仅保存最近 7 天的密文，最多 100 条。</output></div></section><dialog class="identity"><h3></h3><p>请在可信渠道核对签名公钥。图形仅用于辨认联系人。</p><code></code><p>已入队表示中继接受了密文。对端已解密表示收到签名回执。对端已显示只表示对方允许告知消息曾出现在前台窗口。</p><button>知道了</button></dialog>'
 const q=s=>room.querySelector(s)
 q('h2').textContent='@'+user
 draw(q('.orbit'))
 glyph(q('.peer canvas'),current)
 q('strong').textContent='@'+current.name
 q('.identity h3').textContent='@'+current.name
 q('.identity code').textContent=current.card.split('.')[1]
 q('.peer').onclick=()=>q('.identity').showModal()
 q('.identity button').onclick=()=>q('.identity').close()
 for(const f of friends){
  const btn=document.createElement('button')
  btn.innerHTML='<canvas width="80" height="80"></canvas><span></span><b hidden></b>'
  glyph(btn.querySelector('canvas'),f)
  btn.querySelector('span').textContent='@'+f.name
  btn.setAttribute('aria-pressed',String(f===current));q('.rooms').append(btn)
  q('select').add(new Option('@'+f.name,f.name,false,f===current))
 }
 const close=()=>room.close()
 q('.dismiss').onclick=q('#back').onclick=close
 document.body.append(room);room.showModal()
 return {room,q}
}
export function paint(q,rows,initial=false){
 let resume
 const list=q('.lines'),bottom=list.scrollHeight-list.scrollTop-list.clientHeight<60
 list.replaceChildren()
 const mark=document.createElement('p')
 mark.textContent=rows.length?'签名已核对　·　端到端加密':'还没有本设备可读的消息。发一句问候吧。'
 list.append(mark)
 for(const row of rows){
  const el=document.createElement('div');el.className='bubble'+(row.mine?' own':'')
  el.dataset.seq=row.seq
  if(initial&&row.unread&&!resume)resume=el
  const text=document.createElement('p');text.textContent=row.text; text.dir='auto'
  if(/^主机连接测试 · [0-9a-f]{32}$/.test(row.text)){
   text.title=row.text
   text.textContent='主机连接测试 · '+row.text.slice(-6).toUpperCase()
  }
  const time=document.createElement('time')
  const at=new Date(row.at*1000)
  time.dateTime=at.toISOString()
  const t=at.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
  time.textContent=t+'　'+(row.mine?(labels[row.stage]||'已入队'):'已验签')
  time.title=row.mine?(hints[row.stage]||'中继已接收密文，尚无对端回执'):'此设备已验证签名并解密'
  if(row.stage&&row.mine)time.className='verified'
  el.append(text,time);list.append(el)
 }
 // Anchor the oldest unread row exactly once. Live receipts and new
 // messages should not pull a reader away from a scrolled-back position.
 if(resume)list.scrollTop+=resume.getBoundingClientRect().top-list.getBoundingClientRect().top-12
 else if(bottom)list.scrollTop=list.scrollHeight
}
