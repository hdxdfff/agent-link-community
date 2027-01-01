"use strict";
(() => {
const $ = id => document.getElementById(id);
const key = location.hash.slice(1);
history.replaceState({}, "", "/");
const svgNS = "http://www.w3.org/2000/svg";
const paths = {
 search:"M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0zm-2 5.5 5.5 5.5",
 add:"M12 4v16M4 12h16", close:"M6 6l12 12M6 18 18 6", send:"M12 20V4M5 11l7-7 7 7",
 chat:"M4 4h16v13H9l-5 4z M8 9h8 M8 13h5",console:"M3 4h18v16H3z M7 9l3 3-3 3 M13 15h4", folder:"M2 6a1 1 0 0 1 1-1h6l2 2h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z M2 10h20",
 back:"M15 5l-7 7 7 7", more:"M3 12h.5m8 0h1m8 0h.5",
 secure:"M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5L12 2ZM8.5 12l2.4 2.4 4.8-5",
 copy:"M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9q2 0 2 2",
 settings:"M10 3h4l1 2 2 1 2-.3 2 3.5-1.5 1.6v2.4l1.5 1.6-2 3.5-2-.3-2 1-1 2h-4l-1-2-2-1-2 .3-2-3.5 1.5-1.6v-2.4L3 9.2l2-3.5L7 6l2-1Zm5.3 9a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0Z",
 tick:"M5 12l4 4 10-10", ticks:"M2 12l4 4 10-10m-5 9 2 2L23 7",
 pc:"M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm5 17h6m-3-4v4",
 cloud:"M7.5 18H6a4 4 0 0 1 0-8 6.6 6.6 0 0 1 13-1A4.6 4.6 0 0 1 18 18H7.5Z",
 server:"M5 3H19Q21 3 21 5v4Q21 11 19 11H5Q3 11 3 9V5Q3 3 5 3Zm0 10H19Q21 13 21 15v4Q21 21 19 21H5Q3 21 3 19V15Q3 13 5 13ZM7 7h.7M7 17h.7",
 laptop:"M4 16V6q0-2 2-2h12q2 0 2 2v10ZM4 16l-2 3q0 1 2 1h16q2 0 2-1l-2-3",
 clock:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"
};
function make(tag, cls="", content) {
 const n = document.createElement(tag);
 if (cls) n.className = cls;
 if (content !== undefined) n.textContent=content;
 return n;
}
function icon(name) {
 const wrap=make("i"), svg=document.createElementNS(svgNS,"svg"), path=document.createElementNS(svgNS,"path");
 wrap.setAttribute("aria-hidden","true");
 for (const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":name==="more"?3:1.85,"stroke-linecap":"round","stroke-linejoin":"round"})) svg.setAttribute(k,v);
 path.setAttribute("d",paths[name]);svg.append(path);wrap.append(svg);
 return wrap;
}
document.querySelectorAll("[data-icon]").forEach(node=>node.replaceWith(icon(node.dataset.icon)));
// Only a bundled, static illustration is parsed as SVG. All peer input is inserted as text.
const illustration = new DOMParser().parseFromString(horizon(), "image/svg+xml").documentElement;
$("scene").append(document.importNode(illustration,true));
function fitSky(){
 const sky=$("scene").firstElementChild,outer=$("banner");
 const ratio=outer.clientWidth/Math.max(1,outer.clientHeight);
 sky.setAttribute("preserveAspectRatio",ratio>4?"xMaxYMid meet":ratio>3.3?"xMidYMid slice":"xMaxYMid slice");
 outer.classList.toggle("wide",ratio>4);
 outer.classList.toggle("panorama",ratio>4.15);
}
new ResizeObserver(fitSky).observe($("banner"));
fitSky();
const states={incoming:"请求与你配对",outgoing:"等待对方确认",connected:"已配对",verify:"等待本机核对",rejected:"已拒绝",blocked:"已屏蔽",changed:"身份或配对已变更",removed:"对方已解除",closed:"已解除"};
const stages={
 local_pending:["本地待发","clock","wait","已保存在本机。后台连接中继后将尝试发送。"],
 sending:["正在提交","clock","wait","已创建加密信封，等待中继确认。"],
 relay_saved:["中继已保存，等待设备签收","tick","wait","对方上线后可收取加密消息。暂未收到对端设备的签名回执。"],
 device_received:["设备已签收","ticks","good","对端主机已确认收到这封消息。尚无程序处理或操作完成的回执。"],
 program_processed:["程序已处理","ticks","good","对端已返回与这封消息关联的处理回执或决策。请在会话中查看具体内容。"],
 operation_completed:["已收到完成回执","ticks","good","对端已返回完成回执或结果。请核对回信中的实际结果。"],
 cancelled:["已取消","close","problem","这封本地待发消息已取消。"],
 receipt_timeout:["签收超时","clock","problem","中继暂存期已过，未取得签收回执。请先核对对方的收件箱。"],
 unconfirmed:["待核实，请勿重发","clock","problem","未取得明确的中继确认。为防止重复，已停止重试，后续仍可接收回执。"],
 expired:["已过期","clock","problem","有效期已结束。这封消息不会继续发送。"]
};
const kinds={data:"结构化数据",event:"事件通知","file.offer":"文件邀请","cap.request":"能力申请","cap.decision":"申请回复","cap.result":"操作结果",receipt:"处理回执",presence:"状态通知"};
const errors={
 verify_peer_address:"请粘贴另一台主机的完整 @ 地址。", unknown_address:"没有找到这个主机地址，请与对方核对。",
 access_denied:"操作未获授权。请检查配对与本机授权。", rate_limited:"请求较多，后台会稍后重试。",
 pairing_or_device_set_changed:"配对已变化，请重新核对主机。",identity_not_verified:"主机身份核对未通过，请先核对双方地址。",
 invalid_message_or_parameters:"格式或长度不符合要求，请检查输入。",contact_not_confirmed:"尚未建立有效配对，请刷新后查看。",
 invalid_text:"请发送 1 至 1400 个 UTF-8 字节的普通文字。",request_id_conflict:"该发送编号已被使用，请先核对原消息。",
 local_storage_full:"本机信箱或发送队列已满。",already_dispatched:"已提交给中继，无法取消。请查看最新回执。",
 check_profile_or_busy:"未能打开本机的加密存储。", network_unavailable:"中继暂时无法连接，后台会自动重试。",
 start_host_first_or_check_profile:"后台已退出或重启。请关闭窗口，重新打开收件箱。",
 send_unconfirmed_check_receive_first:"暂时无法核实结果。请先刷新收件箱。"
};
const dialog=document.querySelector("dialog"), sheet=$("sheet"), list=$("timeline"), text=$("text");
const narrow=matchMedia("(max-width:720px)");
const drafts=new Map();
let current, self, contacts=[], historyRows=[], older=[], moreHistory=false, menuVersion="", threadVersion="";
let revision=0, loading=false, running=true, activeSend=false, toastTimer, seenCursor=-1, extraPage=false;
function say(s) {
 clearTimeout(toastTimer);$("toast").textContent=s;$("toast").hidden=false;
 toastTimer=setTimeout(()=>$("toast").hidden=true,2800);
}
function alertAt(n,s=""){n.hidden=!s;n.textContent=s}
function explain(e){return errors[e.message]||"请求没有完成。请确认本机后台仍在运行，再试一次。"}
async function api(op,args={}) {
 if(!/^[0-9a-f]{64}$/.test(key)) throw Error("start_host_first_or_check_profile");
 const r=await fetch("/local",{method:"POST",headers:{"Content-Type":"application/json","X-Host-Window":key},body:JSON.stringify({op,...args}),credentials:"omit",cache:"no-store"});
 if (r.status===403) throw Error("start_host_first_or_check_profile");
 const x=await r.json();
 if (!r.ok||x.error)throw Error(x.error||"local");
 return x;
}
function button(label,fn,cls="secondary"){
 const n=make("button",cls,label);n.type="button";
 n.onclick=async()=>{
   n.disabled=true;
   try{alertAt($("error"));await fn()}
   catch(e){if(dialog.open)alertAt($("error"),explain(e));else say(explain(e))}
   finally{n.disabled=false}
 };
 return n;
}
const title=r=>r.alias||(r.name.startsWith("al_")?"主机 "+r.name.slice(-5).toUpperCase():"@"+r.name);
const target=r=>({peer:r.address,binding:r.binding});
const atBottom=()=>list.scrollHeight-list.clientHeight-list.scrollTop<56;
const jump=()=>{list.scrollTop=list.scrollHeight;$("latest").hidden=true;markSeen()};
const usingChat=()=>!document.body.classList.contains('devices25')&&(!narrow.matches||document.body.classList.contains("chat"));
const connected=r=>r?.state==="connected";
const clock=at=>new Date(at*1000).toLocaleTimeString("zh-CN",{hour12:false,hour:"2-digit",minute:"2-digit"});
function date(at,short=false){
 const d=new Date(at*1000),today=new Date(), yesterday=new Date();yesterday.setDate(today.getDate()-1);
 const same=d.toDateString()===today.toDateString(),prev=d.toDateString()===yesterday.toDateString();
 if(short&&(same||prev))return same?clock(at):"昨天";
 const y=today.getFullYear()!==d.getFullYear()?d.getFullYear()+" 年 ":"";
 return (same?"今天，":prev?"昨天，":"")+y+(d.getMonth()+1)+" 月 "+d.getDate()+" 日";
}
function describe(p){
 switch(p.kind){
 case "text":return p.text;
 case "event":return p.event+"\n"+JSON.stringify(p.data,null,2);
 case "cap.request":return p.capability+" · "+p.resource+"\n"+(p.until<Date.now()/1000?"申请已过期":"仅供审核，不自动执行");
 case "file.offer":return p.resource+" · "+p.size+" 字节\n仅有文件信息";
 case "cap.decision":return p.stage==="accepted"?"同意申请":"拒绝申请";
 case "receipt":return stages[p.stage]?.[0]||"收到回执";
 case "presence":return p.until<Date.now()/1000?"状态已过期":p.stage==="away"?"已离开":"可联系";
 default:return JSON.stringify(p.data,null,2);
 }
}
function preview(row){
 const m=row.latest;if(!m)return states[row.state];
 const summary=m.message.kind==="text"?m.message.text:"["+kinds[m.message.kind]+"]";
 return (m.direction==="out"?"我　":"")+summary.replace(/\s+/g," ");
}
function edit(){return drafts.get(current?.binding)||{value:""}}
function adjust(){
 const bytes=new TextEncoder().encode(text.value.trimEnd()).length;
 $("meter").hidden=bytes<1050;
 $("meter").textContent=bytes+" / 1400";
 $("meter").classList.toggle("over",bytes>1400);
 $("send").disabled=activeSend||bytes>1400||!running;
}
text.oninput=()=>{
 alertAt($("senderror"));
 if(current)drafts.set(current.binding,{value:text.value});
 adjust();
};

function drawPeers() {
 const needle=$("filter").value.toLowerCase().trim();
 const shown=contacts.filter(r=>[title(r),r.address].some(v=>v.toLowerCase().includes(needle)));
 const version=JSON.stringify([shown,current?.binding,needle,usingChat()]);
 if(version===menuVersion)return;
 menuVersion=version;
 $("peers").replaceChildren();
 if(!shown.length){
  const info=make("div","no-results",needle?"通讯录里没有这台主机。":"配对后，主机会保留在这里。");
  const a=button("添加主机",()=>addHost(needle.startsWith("@")?needle:""),"link");
  info.append(make("br"),a);$("peers").append(info);return;
 }
 for(const row of shown){
  const active=!document.body.classList.contains("devices25")&&row.binding===current?.binding;
  const b=button("",()=>choose(row),"peer"+(active?" active":"")+(row.unread?" hasnew":""));
  if(active)b.setAttribute("aria-current","true");
  const alias=title(row);
  b.title=alias+" · @"+row.name;
  const type=/云|cloud|dot/i.test(alias)?1:/服务器|server|nas/i.test(alias)?3:/客厅|家用|笔记本|laptop/i.test(alias)?2:0;
  const avatar=make("span","avatar c"+type);
  avatar.append(icon(["pc","cloud","laptop","server"][type]));
  b.append(avatar,make("b","",alias),make("time","",row.latest?date(row.latest.created,true):""),make("span","preview",preview(row)));
  if(row.unread)b.append(make("span","unread",row.unread>99?"99+":String(row.unread)));
  $("peers").append(b);
 }
}
function choose(r) {
 if(!r)return;
 document.body.classList.remove("devices25");document.body.classList.add("chat");
 current=r;older=[];seenCursor=-1;threadVersion="";historyRows=[];extraPage=false;
 list.replaceChildren();
 $("footer").hidden=true;$("latest").hidden=true;
 text.value=edit().value;adjust();alertAt($("senderror"));
 drawPeers();drawHeading();return refresh();
}
function drawHeading(){
 const r=current;
 remote.select(connected(r)?r:null);
 $("name").textContent=r?title(r):"主机收件箱";
 $("name").title=$("name").textContent;
 $("handle").textContent=r?"@"+r.name:self.address;
 $("badge").textContent=r?(connected(r)?"已配对　·　端到端加密":states[r.state]):"Agent Link Host";
 $("more").title=r?"主机详情":"本机设置";
 $("footer").hidden=!connected(r);
 text.placeholder=connected(r)?"发送给 "+title(r):"输入消息";
}
function stack(cls,...nodes){const d=make("div",cls);d.append(...nodes);return d}
const group=(...nodes)=>stack("actions",...nodes);
const par=s=>make("p","",s);
function emptyView(h,p,...actions) {
 const box=stack("center",make("h2","",h),par(p));
 if(actions.length)box.append(group(...actions));
 list.replaceChildren(box);
}
function idle(r) {
 if(!r){
  emptyView("连接另一台电脑","在另一台电脑也打开 Agent Link Host。交换主机地址，确认一次，以后就能直接互发消息。",
    button("复制我的地址",()=>copy(self.address)),button("添加主机",()=>addHost(),"primary"));return;
 }
 if(connected(r)){
  emptyView("发出第一封消息","对方关机时，中继会暂存加密消息。等它再次连接，签收状态会自动更新。",
   button("写消息",()=>text.focus(),"link"));return;
 }
 if(r.removal_pending){
  const op={rejected:"reject",blocked:"block",closed:"disconnect"}[r.state];
  const actions=op?[button("重试同步",()=>confirmPeer(r,op),"primary")]:[];
  if(r.state==="blocked")actions.push(button("解除屏蔽",()=>confirmPeer(r,"unblock")));
  emptyView(states[r.state],"本机已停止收发。中继还没确认，请联网后重试同步。",...actions);return;
 }
 const check=button("核对并配对",()=>confirmPeer(r,"accept"),"primary");
 switch(r.state){
 case "incoming":case "verify":
  emptyView(states[r.state],"请先在另一台主机上核对完整地址和身份指纹。配对后双方能交换消息，程序要单独授权。",
    button(r.state==="incoming"?"拒绝":"解除",()=>confirmPeer(r,r.state==="incoming"?"reject":"disconnect")),check);break;
 case "outgoing":
  emptyView("等待对方确认","请在对方电脑上打开收件箱，找到来自 "+self.address+" 的请求。配对后这里会自动更新。",button("撤销申请",()=>confirmPeer(r,"disconnect")));break;
 case "blocked":
  emptyView("已屏蔽","本机已停止与这台主机通信。解除屏蔽后，仍需重新配对。",button("解除屏蔽",()=>confirmPeer(r,"unblock")));break;
 default:
  emptyView(states[r.state],"已停止收发，原有程序授权已失效。请重新核对主机地址，再决定是否联系。",
   button("重新添加",()=>addHost(r.address),"primary"));
 }
}
function messageRow(m) {
 const out=m.direction==="out",p=m.message;
 const el=make("article","msg "+m.direction);
 const body=make("div","bubble");body.dir="auto";
 if(p.kind!=="text")body.append(make("span","kind",kinds[p.kind]));
 body.append(document.createTextNode(describe(p)));
 el.append(body);
 const [label,ico,cls]=out?stages[m.status]:["签名已验证","secure","good"];
 const meta=button("",()=>receipt(m),"meta "+cls);
 const q=make("span","",label);q.append(icon(ico));
 meta.append(make("time","",clock(m.created)),q);
 meta.title="查看消息详情";el.append(meta);
 return el;
}
function drawThread(rows,more,first,prepend=false){
 const r=current;
 const version=JSON.stringify([r?.binding,rows,more]);
 if(version===threadVersion&&!first)return;
 const tail=atBottom(),previous=list.scrollHeight,oldTop=list.scrollTop;
 const fresh=historyRows.at(-1)?.id!==rows.at(-1)?.id;
 threadVersion=version;
 historyRows=rows;
 if(!rows.length){idle(r);return}
 const contents=document.createDocumentFragment();
 if(more)contents.append(button("查看更早的消息",loadEarlier,"link earlier"));
 let day="";
 for(const row of rows){
  const d=date(row.created);
  if(day!==d){contents.append(make("div","date",d));day=d}
  contents.append(messageRow(row));
 }
 list.replaceChildren(contents);
 if(prepend)list.scrollTop=oldTop+list.scrollHeight-previous;
 else if(first||tail)jump();
 else{list.scrollTop=oldTop;if(fresh)$("latest").hidden=false}
}
async function loadEarlier() {
 const r=current,ref=++revision;
 const b=await api("panel",{...target(r),after:historyRows[0].cursor});
 if(ref!==revision||r.binding!==current?.binding||!b.messages.length)return;
 older=b.messages.concat(historyRows.slice(0,-50));moreHistory=b.more;extraPage=true;
 drawThread(b.messages.concat(historyRows),b.more,false,true);
}
function markSeen() {
 const last=historyRows.at(-1);
 if(remote.busy()||!last||!current?.unread||!usingChat()||!atBottom()||document.visibilityState==="hidden"||dialog.open||seenCursor===last.cursor)return;
 seenCursor=last.cursor;
 api("seen",{...target(current),after:last.cursor}).then(()=>{if(current?.address===last.peer){current.unread=0;drawPeers()}}).catch(()=>{seenCursor=-1});
}
function byActivity(a,b){
 const rank=r=>({incoming:0,verify:0,connected:1,outgoing:2,blocked:4}[r.state]??3);
 return rank(a)-rank(b)||(b.latest?.cursor||0)-(a.latest?.cursor||0)||a.name.localeCompare(b.name);
}
function statusBar(){
 $("os").textContent=({windows:"我的 Windows 电脑",linux:"我的 Linux 主机",android:"我的 Android 手机",darwin:"我的 Mac"})[self.platform]||"本机";
 const err=self.sync_error;
 const ok=self.relay_online&&!err;
 $("network").textContent=ok?"已连接消息中继":err?"同步待恢复":self.last_sync?"定期同步中":"正在连接中继…";
 $("network").className="connection "+(ok?"online":err?"warn":"");
 alertAt($("note"),err?(errors[err]||"同步暂时未完成。后台会重试，消息状态按实际回执更新。"):self.held?self.held+" 封消息在本机排队，等待对端签收较早的消息。":"");
}
async function refresh(){
 if(!running)return;
 const ref=++revision,selected=current;
 loading=true;
 try{
  const v=await api("panel",selected?target(selected):{});
  if(ref!==revision)return;
  self=v.self;contacts=v.contacts.sort(byActivity);
  panelUp26=true;statusBar();paint25();pulse26();
  const next=(selected&&contacts.find(r=>r.name===selected.name))||contacts[0];
  const changed=current?.binding!==next?.binding;
  current=next;
  if(changed){
   older=[];historyRows=[];seenCursor=-1;extraPage=false;threadVersion="";list.replaceChildren();$("latest").hidden=true;
   text.value=edit().value;alertAt($("senderror"));adjust();
   if(dialog.open&&selected)dialog.close();
  }
  drawPeers();drawHeading();
  if(changed&&connected(next))return await refresh();
  const first=!threadVersion;
  let rows=v.messages;
  if(extraPage&&rows.length){
   const lo=rows[0].cursor;
   const prefix=historyRows.filter(r=>r.cursor<lo);
   if(!historyRows.some(r=>r.cursor===lo)){older=[];extraPage=false}
   else older=prefix;
  }
  drawThread(older.concat(rows),extraPage?moreHistory:v.more,first);
  markSeen();
 }catch(e){
  if(ref!==revision)return;
  panelUp26=false;reset26();paint25();
  $("network").textContent="本机连接中断";$("network").className="connection warn";
  alertAt($("note"),explain(e));
  if(!self){home25.replaceChildren(par("无法连接本机后台"),button("重新连接",refresh,"primary"));emptyView("无法连接本机后台",explain(e))}
 }finally{if(ref===revision)loading=false}
}
list.onscroll=()=>{if(atBottom()){$("latest").hidden=true;markSeen()}};
$("latest").onclick=jump;
$("filter").oninput=drawPeers;
$("back").onclick=()=>{remote.leave();hub19()};
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
window.addEventListener("resize",markSeen);
$("compose").onsubmit=async event=>{
 event.preventDefault();
 if(!connected(current)||activeSend)return;
 const peer=current;
 const before=edit();
 const content=text.value.trimEnd();
 if(!content.trim()){alertAt($("senderror"),"请先输入消息。");text.focus();return}
 if(new TextEncoder().encode(content).length>1400){alertAt($("senderror"),errors.invalid_text);return}
 if(!before.ref)before.ref=crypto.randomUUID().replaceAll("-","");
 drafts.set(peer.binding,before);activeSend=true;adjust();
 try{
  const response=await api("post",{...target(peer),request_id:before.ref,message:{kind:"text",text:content}});
  if(!response.id)throw Error("local");
  if(drafts.get(peer.binding)===before){
   drafts.delete(peer.binding);
   if(current?.binding===peer.binding){text.value="";alertAt($("senderror"));text.focus()}
  }
  await refresh();
  if(current?.binding===peer.binding)jump();
 }catch(e){
  if(current?.binding===peer.binding)alertAt($("senderror"),explain(e));
  else say("未能确认发往 "+title(peer)+" 的消息。请核对会话。");
 }finally{activeSend=false;adjust()}
};
text.onkeydown=e=>{
 if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
  e.preventDefault();$("compose").requestSubmit();
 }
};

function modal(h,...items){
 dialog.classList.toggle("manager20",h==="双栏文件");
 dialog.classList.toggle("hub19",h==="设备中心");
 $("modalheading").textContent=h;alertAt($("error"));sheet.replaceChildren(...items);
 if(!dialog.open)dialog.showModal();sheet.scrollTop=0;
}
function field(label,placeholder="",value="",len=128){
 const n=make("label","",label),input=make("input");
 input.placeholder=placeholder;input.value=value;input.autocomplete="off";input.spellcheck=false;input.maxLength=len;n.append(input);
 return [n,input];
}
async function copy(s,control){
 if(!s)return;
 try{await navigator.clipboard.writeText(s);if(control)control.textContent="已复制";else say("已复制主机地址")}
 catch{modal("复制主机地址",par("点选完整地址并复制。"),make("code","",s));selectText(sheet.querySelector("code"))}
}
function selectText(node){const r=document.createRange();r.selectNodeContents(node);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r)}
function addressBlock(address){
 const btn=button("复制地址",()=>copy(address,btn),"link");
 return stack("entry",make("code","",address),btn);
}
function fingerprintLabel(id) {
 return make("code","",id.replace(/(.{8})/g,"$1 ").trim());
}
function nearby20(){
 const rows=make("div"),msg=par("在同一局域网的两台设备上都开启发现。将公开签名主机地址两分钟，配对仍需双方确认。");
 const stop=()=>api("discover20",{scope:"stop"}).catch(()=>{});
 const end=async addr=>{await stop();if(rows.isConnected&&dialog.open)addHost(addr)};
 const start=button("开始发现",async()=>{
  let v=await api("discover20",{scope:"start"});start.hidden=true;
  while(rows.isConnected&&dialog.open&&v.until*1000>Date.now()){
   msg.textContent="发现已开启 · 剩余 "+Math.ceil((v.until*1000-Date.now())/1000)+" 秒";
   rows.replaceChildren(...(v.peers.length?v.peers.map(addr=>button(addr.split("#")[0]+"  ·  核对地址",()=>end(addr))):[par("正在等待附近设备…")]));
   await new Promise(done=>setTimeout(done,1600));v=await api("discover20");
  }
  if(rows.isConnected&&dialog.open){msg.textContent="发现已结束";start.hidden=false;rows.replaceChildren()}
 },"primary");
 modal("附近设备",msg,rows,group(button("停止并返回",()=>end("")),start));
 dialog.addEventListener("close",stop,{once:true});
}
function addHost(value=""){
 if(!self){say("请先连接本机后台。");return}
 const [box,input]=field("另一台设备的地址","输入 10 位配对码或 @al_ 地址",value);
 const short=()=>input.value.trim().replace(/^link-code:1:/,"").replace(/[ -]/g,"");
 let issued="";
 const share=button("复制配对码",()=>copy(issued,share),"link");
 share.hidden=true;
 const ticket=button("生成配对码",async()=>{
  const v=await api("invite25",{scope:"issue"});
  if(!ticket.isConnected)return;
  issued=v.code;share.hidden=false;
  ticket.textContent=v.code.slice(0,5)+" "+v.code.slice(5);
  ticket.title="点击生成另一组号码，先前号码在有效期内仍可使用";
 });
 const confirm=button("发送配对申请",async()=>{
  if(/^[0-9]{10}$/.test(short())){
   const number=short();let v;
   try{v=await api("invite25",{scope:"lookup",id:number})}catch{
    alertAt($("error"),"配对码不可用。请检查网络或让对方重新生成。");return
   }
   if(!input.isConnected||short()!==number)return;
   input.value=v.address;ready();
   alertAt($("error"),"请与对方核对上方主机地址，然后发送申请。");return
  }
  const address=input.value.trim().replace(/^link-pair:1:/,"");
  if(!address||address===self.address)throw Error("verify_peer_address");
  const r=await api("pair",{peer:address});
  dialog.close();$("filter").value="";
  await refresh();
  const peer=contacts.find(p=>p.address===address);
  if(peer)await choose(peer);
  say(r.state==="connected"?"配对已确认":"申请已发送，请在另一台主机上确认。");
 },"primary");
 const invite=button("复制邀请",()=>copy("link-pair:1:"+self.address,invite),"link");
 const paste=button("粘贴邀请",async()=>{try{input.value=(await navigator.clipboard.readText()).trim().replace(/^link-pair:1:/,"");ready();input.focus()}catch{input.focus();say("长按输入框或按 Ctrl + V 粘贴邀请")}},"link");
 modal("添加主机",par("在两台设备间分享配对码或邀请。双方核对后，配对长期保留。"),addressBlock(self.address),group(ticket,share,invite,paste,button("附近设备",nearby20)),par("配对码 5 分钟内可查询一次公开地址。核对地址后再发送申请。"),box,group(confirm));
 const ready=()=>{const a=input.value.trim().replace(/^link-pair:1:/,"");confirm.textContent=/^[0-9]{10}$/.test(short())?"查找设备":"发送配对申请";confirm.disabled=!a||a===self.address;confirm.title=confirm.disabled?"请粘贴另一台主机的邀请":a};
 input.oninput=ready;ready();
 input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)confirm.click()};input.focus();
}
async function action(op,r,extra={}) {
 const v=await api(op,{...target(r),...extra});
 dialog.close();
 await refresh();
 if(v.relay_removed===false)say("本机已停止通信。中继端尚未确认解除，请稍后再试。");
 return v;
}
function confirmPeer(r,op) {
 const [label,hint]={
  accept:["确认配对","请从另一台主机的本机设置中核对地址和指纹。确认后双方可互发消息。"],
  block:["屏蔽主机","将停止与这台主机通信，撤销本配对的程序授权，取消尚未提交的消息。已提交的消息无法撤回。"],
  reject:["拒绝申请","对方需要重新向你申请配对。"],
  disconnect:[r.state==="outgoing"?"撤销申请":"解除配对","本机将停用此关系，撤销程序授权，取消尚未提交的消息。已提交的消息无法撤回。重新配对会开启新会话。"],
  unblock:["解除屏蔽","原配对和程序授权不会恢复。"]
 }[op];
 modal(label,par(hint),make("h3","",title(r)),addressBlock(r.address),make("h3","","对端身份指纹"),fingerprintLabel(r.fingerprint),
 group(button("取消",()=>dialog.close()),button(label,()=>action(op,r),op==="accept"||op==="unblock"?"primary":"danger")));
}
async function details(r) {
 if(!r)return myHost();
 const rows=[par(states[r.state]),addressBlock(r.address)];
 if(connected(r)){
  const [label,input]=field("本机备注","例如 Ubuntu 工作站",r.alias||"",64);
  const save=button("保存备注",async()=>{
   if(Array.from(input.value.trim()).length>32){alertAt($("error"),"备注最多可写 32 个字符。");input.focus();return}
   await action("rename",r,{label:input.value});say("备注已保存在这台电脑上")
  },"primary");
  input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)save.click()};
  rows.push(label,group(save),stack("entry",make("h3","","本机程序"),button("管理授权",()=>permissions(r),"link")));
 }
 rows.push(make("h3","","主机身份指纹"),fingerprintLabel(r.fingerprint));
 if(r.state==="blocked")rows.push(group(button("解除屏蔽",()=>confirmPeer(r,"unblock"))));
 else {
  const items=[button("屏蔽",()=>confirmPeer(r,"block"),"danger")];
  if(["connected","outgoing","verify","changed"].includes(r.state))items.push(button(r.state==="outgoing"?"撤销申请":"解除配对",()=>confirmPeer(r,"disconnect"),"danger"));
  if(r.state==="incoming")items.push(button("核对并配对",()=>confirmPeer(r,"accept"),"primary"));
  rows.push(group(...items));
 }
 modal("主机详情",...rows);
}
function myHost(){
 if(!self)return;
 const last=self.last_sync?new Date(self.last_sync*1000).toLocaleString("zh-CN"):"正在等待首次同步";
 modal("我的主机",par("在另一台电脑的“添加主机”中输入这个公开地址。"),addressBlock(self.address),
 make("h3","","本机身份指纹"),fingerprintLabel(self.fingerprint),
 par("已配对 "+self.paired+" 台　·　待发 "+self.pending+" 封　·　本地共 "+self.stored+" 封"),par("上次成功同步　"+last),
 group(button("添加主机",()=>addHost()),button("立即同步",async()=>{await api("sync");await refresh();myHost()},"primary")),
 par("关闭窗口后，后台继续收信。退出后台后，重新打开收件箱即可恢复。"),
 group(button("退出后台…",stopDialog,"danger")));
}
function stopDialog(){
 modal("退出后台",par("本机将停止收发，待发消息会保留到下次启动。"),group(button("取消",myHost),button("确认退出",async()=>{
  await api("stop");running=false;revision++;dialog.close();
  $("network").textContent="正在退出后台";$("network").className="connection";
  $("footer").hidden=true;$("add").disabled=true;$("self").disabled=true;$("more").disabled=true;
  $("peers").replaceChildren();alertAt($("note"));document.body.classList.add("chat");
  emptyView("已请求退出后台","请关闭这个窗口。下次打开收件箱时，使用原有配对继续通信。");
 },"danger")));
}
function receipt(m) {
 const mine=m.direction==="out",p=m.message;
 const [stage,,,info]=mine?stages[m.status]:["本机已签收","","","本机已验证对方的签名并保存消息。程序授权与这个签收相互独立。"];
 const parts=[make("h3","",stage),par(info),par((mine?"本机提交　":"对端发送　")+new Date(m.created*1000).toLocaleString("zh-CN")),par("本地更新　"+new Date(m.updated*1000).toLocaleString("zh-CN"))];
 if(p.until)parts.push(par("有效期至　"+new Date(p.until*1000).toLocaleString("zh-CN")));
 if(p.kind!=="text")parts.push(make("code","",JSON.stringify(p,null,2)));
 parts.push(make("h3","","本机消息编号"),make("code","",m.id));
 if(m.wire_id&&m.id!==m.wire_id)parts.push(make("h3","","通信编号"),make("code","",m.wire_id));
 if(mine&&m.status==="local_pending")parts.push(group(button("取消发送",async()=>{await api("cancel",{id:m.id});dialog.close();await refresh()},"danger")));
 modal("消息详情",...parts);
}
const labels={read:"读取收件箱",write:"发送消息",status:"查询投递",request:"提出能力申请"};
async function permissions(r){
 const items=[par("授权仅适用于本机的受信程序与 "+title(r)+" 之间的通信。每条授权有独立次数和期限。")];
 const grants=(await api("grants")).grants.filter(g=>g.peer==="@"+r.name);
 for(const g of grants){
  const [app,perm]=g.permission.split(".");
  const summary=make("div");
  summary.append(make("h3","",app+" · "+labels[perm]),par("剩余 "+g.remaining+" 次　到期 "+new Date(g.until*1000).toLocaleString("zh-CN")));
  if(g.resource)summary.append(par(g.capability+" · "+g.resource));
  items.push(stack("entry",summary,button("撤销",async()=>{await api("revoke",{id:g.grant});await permissions(r)},"danger")));
 }
 if(!grants.length)items.push(par("当前没有程序授权。"));
 items.push(group(button("返回",()=>details(r)),button("新增授权",()=>newGrant(r),"primary")));
 modal("程序授权",...items);
}
function select(label,opts) {
 const box=make("label","",label),control=make("select");
 for(const [id,name] of Object.entries(opts))control.add(new Option(name,id));
 box.append(control);return [box,control];
}
function newGrant(r) {
 const [a,app]=select("本机接入方式",{python:"Python SDK",mcp:"MCP 工具"});
 const [b,scope]=select("允许的操作",labels);
 const [c,count]=field("次数","1–10000","1");
 const [d,minutes]=field("有效分钟","1–129600","15");
 const [e,cap]=field("能力名称","例如 git.summary"),[f,resource]=field("资源标识","例如 project-a");
 const extra=stack("split",e,f);
 count.inputMode=minutes.inputMode="numeric";extra.hidden=true;
 scope.onchange=()=>{extra.hidden=scope.value!=="request"};
 const submit=button("核对授权",()=>{
  if(!/^[1-9]\d*$/.test(count.value)||!/^[1-9]\d*$/.test(minutes.value)||+count.value>10000||+minutes.value>129600)throw Error("invalid_message_or_parameters");
  const grant={scope:app.value+"."+scope.value,count:+count.value,minutes:+minutes.value};
  if(scope.value==="request"){
   grant.capability=cap.value.trim();grant.resource=resource.value.trim();
   if(!grant.capability||!grant.resource)throw Error("invalid_message_or_parameters");
  }
  const what={read:"每次可读取这个联系人的一批历史来信，最多 50 封。",write:"允许发送文字、事件和结构化数据。",status:"可查询本机发给该联系人的投递状态。",request:"仅可发出申请　"+cap.value.trim()+" · "+resource.value.trim()}[scope.value];
  modal("确认授权",make("h3","",title(r)),make("code","",r.address),
    par(app.selectedOptions[0].text+" · "+labels[scope.value]+" · "+grant.count+" 次 · "+grant.minutes+" 分钟"),par(what),
    par("此授权不会给对方开放命令或文件。程序名称用于区分接入方式，请只在可信系统账号下使用。"),
    group(button("取消",()=>permissions(r)),button("确认授权",async()=>{await api("allow",{...target(r),...grant});await permissions(r)},"primary")));
 },"primary");
 modal("新增程序授权",par("只为 "+title(r)+" 授权。请从一次、短期授权开始。"),stack("split",a,b),stack("split",c,d),extra,group(button("取消",()=>permissions(r)),submit));
}
function scope19(s){
 return (s==="both"?"files+terminal":s||"").split("+").map(x=>({terminal:"终端",files:"收件",share:"共享下载",clip:"剪贴板",desktop:"桌面",tabs:"持久终端",large:"分段传输",tree:"子目录",manage:"管理文件",folders:"目录收件"})[x]).filter(Boolean).join(" · ")||"仅消息";
}
const probes19=new Map();
// The first check is manual. Keep only successfully checked devices in
// this window, and never poll a peer while the user is in another view.
const watched26=new Map(), pending26=new Map();
let checking26=false, panelUp26=true;
function forget26(id){
 watched26.delete(id);pending26.delete(id);probes19.delete(id)
}
function reset26(){
 for(const id of new Set([...probes19.keys(),...pending26.keys(),...watched26.keys()]))forget26(id)
 homeKey25=""
}
async function probe26(r,manual){
 const id=r.binding,previous=watched26.get(id);
 if(navigator.onLine===false||pending26.has(id)||!panelUp26||!connected(r))return;
 const ticket={};pending26.set(id,ticket);
 if(manual){probes19.set(id,{waiting:true,expires:Date.now()+90000});paint25()}
 let result={},fault="";
 try{result=await api("access-extra",{...target(r),scope:"status"})}catch(e){fault=e.message}
 if(pending26.get(id)!==ticket)return;
 pending26.delete(id);
 if(!contacts.some(x=>x.binding===id&&connected(x))||!panelUp26||!running){forget26(id);return}
 const now=Date.now(),failures=(previous?.failures||0)+1;
 if(result.allowed)watched26.set(id,{due:now+30000,failures:0});
 else if(previous&&["remote_unavailable","request_id_conflict"].includes(fault))
  watched26.set(id,{due:now+Math.min(120000,15000*2**Math.min(failures-1,3)),failures});
 else watched26.delete(id);
 probes19.set(id,{...result,expires:now+45000});paint25()
}
async function pulse26(){
 if(!running||!panelUp26||checking26||document.hidden||dialog.open||!document.body.classList.contains("devices25")||navigator.onLine===false)return;
 const now=Date.now();
 const next=contacts.filter(r=>connected(r)&&!pending26.has(r.binding)&&watched26.get(r.binding)?.due<=now)
  .sort((a,b)=>watched26.get(a.binding).due-watched26.get(b.binding).due)[0];
 if(!next)return;
 checking26=true;
 try{await probe26(next,false)}finally{checking26=false}
}
window.addEventListener("online",()=>{
 for(const w of watched26.values())w.due=0;
 if(!loading&&!document.hidden)refresh()
});
window.addEventListener("offline",()=>{
 probes19.clear();pending26.clear();paint25()
});
const home25=make("section","home25");
home25.setAttribute("aria-label","设备首页");
document.querySelector("main").before(home25);
let homeKey25="";
const machine25=(alias)=>{
 const kind=/云|cloud|dot/i.test(alias)?"cloud":/服务器|server|nas/i.test(alias)?"server":/客厅|家用|笔记本|laptop/i.test(alias)?"laptop":"pc";
 const image=make("div","machine25 "+kind);image.append(icon(kind));return image
};
function hub19(){
 if(remote.busy()){say("请先结束或挂起当前会话");return}
 document.body.classList.remove("chat");document.body.classList.add("devices25");
 homeKey25="";drawPeers();paint25();
}
function paint25(){
 for(const id of new Set([...probes19.keys(),...pending26.keys(),...watched26.keys()]))
  if(!contacts.some(x=>x.binding===id&&connected(x)))forget26(id);
 if(!document.body.classList.contains("devices25"))return
 if(!panelUp26){home25.replaceChildren(par("本机连接中断，正在重试…"));return}
 if(!self||!running){home25.replaceChildren(par("正在连接本机服务…"));return}
 const now=Date.now();
 for(const [id,x] of probes19)if(x.expires<=now||!contacts.some(r=>r.binding===id))probes19.delete(id);
 const paired=contacts.filter(connected),online=paired.filter(r=>probes19.get(r.binding)?.allowed);
 const stamp=JSON.stringify([contacts,Array.from(probes19),self.sync_error,self.relay_online,self.address,watched26.size,navigator.onLine]);
 if(stamp===homeKey25)return;
 homeKey25=stamp;
 const headline=stack("headline25",stack("",make("h1","","我的设备"),make("p","",paired.length+" 台已配对　·　"+online.length+" 台刚刚接通")),button("＋ 添加设备",()=>addHost(),"primary"));
 const net=stack("net25",stack("cap25",make("span","",self.sync_error?"消息同步中断":self.relay_online?"消息中继已连接":"等待消息中继")),make("h2","",$("os").textContent+" · 本机"),button(self.address,()=>copy(self.address),"copy25"));
 const art=make("div","atlas25");
 art.setAttribute("aria-hidden","true");
 art.innerHTML=`<svg viewBox="0 0 540 210" fill="none">
 <defs><pattern id="grid25" width="54" height="28" patternUnits="userSpaceOnUse"><path d="M0 14 27 0 54 14 27 28Z" stroke="#abc4ff" stroke-opacity=".18"/></pattern>
 <linearGradient id="lid25" x2="1" y2="1"><stop stop-color="#f1f7ff"/><stop offset="1" stop-color="#7c90ff"/></linearGradient>
 <linearGradient id="screen25" x2=".8" y2="1"><stop stop-color="#5271ef"/><stop offset="1" stop-color="#121c58"/></linearGradient></defs>
 <path fill="url(#grid25)" d="M0 0h540v210H0z"/>
 <g stroke="#9beede" stroke-width="2"><path d="m178 141 72-37 48 25 72-37"/><path d="m255 106 60-31-44-23" opacity=".5"/><path d="m297 129 50 26-56 29" opacity=".45"/></g>
 <g fill="#a1ffdf">${[[249,104],[298,129],[321,117],[291,184],[271,52]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="10" opacity=".14"/><circle cx="${x}" cy="${y}" r="3.6"/>`).join("")}</g>
 <g transform="translate(77 42)" stroke="#cadcff" stroke-linejoin="round">
 <path d="M17 64 113 94 112 17 17-10Z" fill="url(#lid25)" stroke-width="5"/>
 <path d="M17 64 113 94 112 17 17-10Z" fill="url(#screen25)"/>
 <path d="M17 64 113 94 66 120 -29 88Z" fill="url(#lid25)"/><path d="m17 71 77 24-20 11-78-25Z" fill="#6877c2"/>
 <path d="M24 48q18-37 39-4t43-10" stroke="#67fee2" stroke-width="3"/><path d="M24 54q18-37 39-4t43-10" stroke="#9abaff"/>
 </g>
 <g transform="translate(343 80)" stroke="#cadcff" stroke-linejoin="round">
 ${[44,22,0].map(y=>`<g transform="translate(0 ${y})"><path d="m0 0 55-28 63 25-58 31Z" fill="url(#lid25)"/><path d="m0 0 60 28v18L0 17Z" fill="#6578ed"/><path d="M60 28 118-3v18L60 46Z" fill="#162568"/><path d="m72 30 8-4m6-3 8-4" stroke="#7fffd4" stroke-width="3"/></g>`).join("")}</g></svg>`;
 const hero=stack("hero25",net,art);
 const list=make("div","nodes25");
 const heading=stack("line25",make("b","","主机连接"),watched26.size?button("暂停自动检查 · "+watched26.size,()=>{reset26();paint25()}):make("small","","检查接通后自动刷新"));
 for(const r of contacts){
  const check=probes19.get(r.binding),valid=connected(r),ready=valid&&!!check?.allowed;
  const go=async action=>{
   if(remote.busy())return;
   const fresh=contacts.find(x=>x.binding===r.binding);
   if(!fresh)return;
   await choose(fresh);
   if(action&&current?.binding===r.binding)$(action).click();
  };
  const test=button(check?.waiting?"正在检查":ready?"重新检查":check?"再次检查":"检查连接",()=>probe26(r,true),ready?"recheck25":"test25");
  test.disabled=!!check?.waiting||navigator.onLine===false;
  const state=!valid?states[r.state]:ready?({ice:"P2P 直连",direct:"私网直连",relay:"加密中继"}[check.route]||"已接通"):check?.waiting?"正在检查…":navigator.onLine===false?"本机网络已断开":watched26.has(r.binding)?"等待重连":check?"暂未接通":"已配对 · 待检查";
  const name=button("",()=>go(),"name25");
  name.append(machine25(title(r)),stack("id25",make("b","",title(r)),make("small","",r.address)));
  const tools=stack("tools25");
  if(valid){
   const scopes=ready?(check.allowed==="both"?["terminal","files"]:check.allowed.split("+")):[];
   if(scopes.includes("desktop"))tools.append(button("桌面",()=>go("desktop20"),"test25"));
   if(scopes.includes("terminal"))tools.append(button("终端",()=>go("term")));
   if(scopes.includes("files")||scopes.includes("share"))tools.append(button("文件",()=>go("files")));
   tools.append(button("连接质量",()=>go("quality21")),test)
  }else tools.append(button("查看申请",()=>go(),"test25"));
  list.append(stack("device25",name,make("span",ready?"reach25":"wait25",state),tools))
 }
 if(!contacts.length)list.append(stack("blank25",make("b","","连接你的第一台设备"),par("在另一台设备打开 Link，选择「添加设备」并生成配对码。"),button("输入配对码",()=>addHost(),"test25")));
 const phone=stack("phone25",button("通讯录",()=>{document.body.classList.remove("devices25","chat");drawPeers()}),button("本机设置",myHost));
 home25.replaceChildren(headline,phone,hero,heading,list)
}
$("center19").onclick=hub19;
const remote=installAccess({icon,scope19,field,selectText,alertAt,$,api,make,button,modal,dialog,say,target,title,explain,group,stack,par,select,markSeen});
$("add").onclick=()=>addHost();
$("close").onclick=()=>dialog.close();
$("self").onclick=myHost;
$("more").onclick=()=>details(current);
$("address").onclick=()=>copy(current?.address||self?.address);
dialog.onclose=markSeen;
document.body.classList.add("devices25");
setInterval(()=>{if(running&&!loading&&!document.hidden)refresh()},2000);
refresh();
})();
