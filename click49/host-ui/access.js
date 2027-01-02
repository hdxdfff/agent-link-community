"use strict";
function installAccess({icon,scope19,field,selectText,alertAt,$,api,make,button,modal,dialog,say,target,title,explain,group,stack,par,select,markSeen}){
 let peer=null, live=null, epoch=0;
 const send=(r,op,params={})=>api("access-"+op,{...target(r),...params});
 const unit=n=>n>=1073741824?(n/1073741824).toFixed(2)+" GiB":n>=1048576?(n/1048576).toFixed(2)+" MiB":n>=1024?(n/1024).toFixed(1)+" KiB":n+" B";
 const fmt=n=>new Date(n*1000).toLocaleString("zh-CN",{hour12:false});
 const encode=b=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
 const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
 const reason=e=>({
  remote_unavailable:"未接通。请确认对端已运行 新版 Host，并在「访问授权」中允许这台设备。若刚断开，请稍后重试。",
  remote_not_allowed:"访问未获允许。请检查双方通讯录同步状态和对端授权。",
  local_ssh_not_ready:"目标主机的 SSH 未就绪。请在 Ubuntu 上确认服务及专用公钥。",
  file_not_confirmed:"未收到保存回执。请先核对对端的接收记录，避免重复发送。",
  invalid_message_or_parameters:"请使用普通文件名，不含特殊符号、路径或开头的点。"
 })[e.message]||explain(e);
 const same=r=>r&&peer?.binding===r.binding;
 function modes(active){
  $("terminal").hidden=!active;
  document.querySelector("main").classList.toggle("remote",active);
  $("term").setAttribute("aria-pressed",String(active));
  $("talk").setAttribute("aria-pressed",String(!active));
 }
 function close(x){
  if(x.id&&x.tab&&!x.parking)sessions20.set(x.r.binding,tabsFor(x.r).filter(t=>t!==x.tab));
  if(x.id){send(x.r,"close",{id:x.id}).catch(()=>{});x.id=""}
 }
 function leave(){
  epoch++;
  document.body.classList.remove("zen");
  $("expand").textContent="专注";$("expand").setAttribute("aria-pressed","false");
  const x=live;live=null;
  if(x){
   clearInterval(x.timer);x.observer?.disconnect();close(x);x.term?.dispose();
   $("screen").replaceChildren();modes(false);
  }
 }
 function selectPeer(r){
  if(peer&&!same(r))leave();
  peer=r;$("modes").hidden=!r;
 }
 function end(x,notice){
  if(live!==x)return;
  $("terminal").classList.remove("active");close(x);clearInterval(x.timer);x.observer?.disconnect();
  x.done=true;
  if(x.term)x.term.options.disableStdin=true;
  $("remoteState").textContent=notice;
  $("remoteClock").textContent="已断开";
  $("hangup").textContent="返回消息";
 }
 const sessions20=new Map();
 let serial20=0;
 function tabsFor(r){
  const a=(sessions20.get(r.binding)||[]).filter(t=>t.stop>Date.now());
  sessions20.set(r.binding,a);return a;
 }
 function paintTabs(x){
  const bar=$("tabs20");bar.replaceChildren();bar.hidden=!x?.tab;
  if(!x?.tab)return;
  for(const t of tabsFor(x.r)){
   const n=button(t.label||"终端 "+t.number,()=>swap20(t),"");
   n.setAttribute("aria-pressed",String(t===x.tab));bar.append(n);
  }
  if(tabsFor(x.r).length<4)bar.append(button("＋ 新终端",()=>swap20({}),""));
  bar.append(button("命名",()=>{
   const [box,input]=field("工作区名称","如 发布检查",x.tab.label||"",28);
   modal("终端工作区",box,par("挂起时与本机恢复凭据一起加密保存。不要在名称中填写命令或口令。"),button("保存",()=>{
    const label=input.value.trim();if(label&&!/^[a-zA-Z0-9一-龥 _-]+$/.test(label))return say("请使用汉字、字母、数字、短横线或下划线");
    if(live===x){x.tab.label=label;paintTabs(x)}dialog.close()
   },"primary"));input.focus()
  },""));
  bar.append(button("挂起",()=>swap20(null),""));
 }
 async function swap20(next){
  const x=live;
  if(!x?.tab||!x.id||x.retry||x.parking||next===x.tab)return;
  x.parking=true;x.term.options.disableStdin=true;
  const screen=x.term.buffer.active,rows=[];
  for(let i=Math.max(0,screen.length-180);i<screen.length;i++)rows.push(screen.getLine(i)?.translateToString(true)||"");
  x.tab.history=rows.join("\r\n").trimEnd().replace(/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,"");
  try{x.tab.key=(await send(x.r,"park20",{id:x.id,label:x.tab.label||""})).id}
  catch{end(x,"挂起失败，请重新打开终端并确认状态。");return}
  if(live!==x)return;
  x.id="";leave();
  if(!next){say("终端已挂起。可重启客户端，回到这台设备的「多标签」恢复。");return}
  await new Promise(done=>setTimeout(done,1200));
  if(same(x.r)&&!live)terminal(next);
 }
 $("multi20").onclick=async()=>{
  if(!peer||live&&!live.done)return;
  leave();const r=peer,seq=epoch;
  try{
   const saved=await send(r,"parked21",{scope:"list"});
   if(!same(r)||seq!==epoch||live)return;
   const mem=tabsFor(r);
   const list=saved.items.map(v=>Object.assign(mem.find(t=>t.ticket===v.ticket)||{number:++serial20},{ticket:v.ticket,key:v.id,label:v.label,stop:v.until*1000}));
   sessions20.set(r.binding,list);
   modal("多标签终端",par("离开前先挂起，重开客户端后可在这里恢复。最多 4 个标签，最长 8 小时。对端服务须保持运行，撤销授权即停止。"),
    ...list.map(t=>group(button(t.label?"恢复 · "+t.label:"恢复终端 "+t.number,()=>{if(same(r)){dialog.close();terminal(t)}}),par("截至 "+fmt(t.stop/1000)),button("忘记标签",async()=>{
     await send(r,"parked21",{scope:"forget",id:t.key});
     sessions20.set(r.binding,tabsFor(r).filter(v=>v!==t));
     if(same(r)){dialog.close();say("已忘记标签。要终止对端进程，请在对端撤销授权。")}
    }))),
    ...(list.length<4?[button("新建持久终端",()=>{if(same(r)){dialog.close();terminal({})}},"primary")]:[]));
  }catch(e){if(same(r))say(reason(e))}
 };
 $("desktop20").onclick=()=>{
  const r=peer;if(!r)return;
  const embedded=window.linkDesktop21||navigator.userAgent.endsWith(" LinkWorkspace/3.1");
  const stop=button("关闭桌面通道",async()=>{await send(r,"desktop20",{scope:"close"});dialog.close();say("桌面通道已关闭")});
  stop.id="deskstop21";
  const launch=async scope=>{
   if(!same(r))return;
   const v=await send(r,"desktop20",{scope});
   if(!same(r)||!dialog.open){await send(r,"desktop20",{scope:"close"});return}
   const info=make("b","",title(r)+" · "+path20(v.route));
   if(v.embedded){modal("远程桌面",info,par("请在内嵌桌面核对证书并登录。"),stop);return}
   modal("远程桌面",info,par(v.launched?"已请求打开 Windows 远程桌面，请在系统窗口中核对证书并登录。":"在 40 秒内用本机 RDP 客户端连接此一次性地址。"),make("code","",v.endpoint),stop);
  };
  modal("远程桌面",make("b","",title(r)),par("请先在对方开启系统远程桌面，并单独授权。核对系统证书后登录。直连最长 4 小时，中继最长 15 分钟、48 MiB。授权到期或撤销即断开。"),
   group(stop,button("系统窗口",()=>launch("open"),embedded?"":"primary"),...(embedded?[button("内嵌桌面",()=>launch("embed21"),"primary")]:[])));
 };
 async function terminal(tab){
  const r=peer;
  if(!r||live)return;
  const started=Date.now(),x=live={r};paintTabs(null);
  document.body.classList.add('chat');
  modes(true);$("terminal").classList.remove("active");
  $("terminalPeer").textContent="SSH  /  "+title(r);$("terminalPeer").title="@"+r.name;
  $("remoteClock").textContent="连接中";
  $("remoteState").textContent="正在核验通讯录中的设备身份与远端授权…";
  $("hangup").textContent="取消";$("expand").hidden=true;
  try{
   const result=await send(r,"open",tab?(tab.ticket?{scope:"retab20",request_id:tab.ticket}:{scope:"tabs20"}):{scope:"terminal19"});
   x.id=result.id;
   if(live!==x){close(x);return}
   const node=$("screen"), term=x.term=new Terminal({allowProposedApi:false,allowTransparency:false,scrollback:2500,
    fontFamily:'Consolas, "DejaVu Sans Mono", monospace',fontSize:innerWidth<550?13:16,lineHeight:1.31,
    cursorBlink:true,cursorStyle:"bar",theme:{background:"#12162c",foreground:"#e7eaff",cursor:"#7df0cf",green:"#6feaca",cyan:"#8fcfff",yellow:"#ffd297",blue:"#a69fff",selectionBackground:"#4b528f"}});
   const fit=new FitAddon.FitAddon();term.loadAddon(fit);term.open(node);
   for(const n of [0,1,2,8,52])term.parser.registerOscHandler(n,()=>true);
   term.attachCustomKeyEventHandler(e=>{
    if(e.ctrlKey&&e.shiftKey&&e.code==="KeyC"&&term.hasSelection()){
     if(e.type==="keydown")navigator.clipboard.writeText(term.getSelection()).catch(()=>say("未能复制选中文本"));
     return false;
    }
    return true;
   });
   let pending=new Uint8Array(), resize, offset=0;
   const size=()=>{if(!node.clientWidth||!node.clientHeight)return;
    const sz=innerWidth<550?13:16;if(term.options.fontSize!==sz)term.options.fontSize=sz;
    fit.fit();resize={count:Math.min(512,Math.max(12,term.cols)),minutes:Math.min(200,Math.max(2,term.rows))}};
   x.observer=new ResizeObserver(size);x.observer.observe(node);size();
   term.onData(text=>{
    if(x.retry||x.parking)return;const b=new TextEncoder().encode(text);
    if(b.length+pending.length>32768){end(x,"输入过长，已断开以免执行截断的内容。");return}
    const all=new Uint8Array(b.length+pending.length);all.set(pending);all.set(b,pending.length);pending=all;
   });
   term.focus();$("terminal").classList.add("active");
   const stop=tab?.stop||started+result.limit*1000;
   if(tab){
    if(!tab.ticket){Object.assign(tab,{number:++serial20,ticket:result.ticket,stop});tabsFor(r).push(tab)}
    if(tab.history)term.write(tab.history+"\r\n");
    x.tab=tab;paintTabs(x);
   }
   const tick=()=>{const s=Math.max(0,Math.floor((stop-Date.now())/1000));$("remoteClock").textContent="剩余 "+Math.floor(s/60)+":"+String(s%60).padStart(2,"0");if(!s)end(x,"已到会话时限。请重新连接。")};
   x.timer=setInterval(tick,1000);tick();
   $("hangup").textContent="断开";$("expand").hidden=false;
   $("remoteState").textContent=""+path20(result.route)+"　·　输入直接发送到远端"+(innerWidth<550?"":"　·　Ctrl + Shift + C 复制选中内容");
   while(live===x&&!x.done&&!x.parking){
    const q={id:x.id,after:offset,request_id:encode(pending.slice(0,4096)),...resize};
    resize=null;pending=pending.slice(4096);
    let v;
    try{v=await send(r,"io",q)}catch(e){
     if(!["remote_unavailable","send_unconfirmed_check_receive_first","Failed to fetch"].includes(e.message))throw e;
     v={closed:true};
    }
    if(live!==x||x.done||x.parking)return;
    if(v.closed){
     pending=new Uint8Array();x.retry=true;term.options.disableStdin=true;
     $("remoteState").textContent="连接中断 · 正在恢复原会话，不重发输入…";
     x.id="";
     const deadline=Math.min(stop,Date.now()+55000);
     for(let wait=1200;live===x&&!x.done&&Date.now()<deadline;wait=Math.min(wait*1.7,6500)){
      await new Promise(resolve=>setTimeout(resolve,wait));
      if(live!==x||x.done||x.parking)return;
      try{
       const next=await send(r,"open",{scope:tab?"retab20":"resume19",request_id:result.ticket});
       x.id=next.id;
       if(live!==x||x.done){close(x);return}
       offset=0;size();x.retry=false;term.options.disableStdin=false;
       $("remoteState").textContent="已恢复原会话 · "+path20(next.route)+" · 请核对上一条输入";
       term.focus();break;
      }catch(e){if(!["remote_unavailable","pairing_or_device_set_changed"].includes(e.message))break}
     }
     if(x.retry){end(x,"会话已结束或授权不可用。可手动开启新会话。");return}
     continue;
    }
    offset=v.offset;
    if(v.data)await new Promise(resolve=>term.write(decode(v.data),resolve));
   }
  }catch(e){if(!x.parking)end(x,reason(e))}
 }
 function confirmTerminal(){
  if(live?.term&&!live.done){live.term.focus();return}
  if(live&&!live.done)return;
  leave();terminal();
 }
 function returnChat(){leave();markSeen()}
 $("expand").onclick=()=>{
  if(!live?.term)return;
  const on=document.body.classList.toggle("zen");
  $("expand").setAttribute("aria-pressed",String(on));
  $("expand").textContent=on?"还原":"专注";
  live.term.focus();
 };
 $("talk").onclick=returnChat;$("hangup").onclick=returnChat;$("term").onclick=confirmTerminal;
 window.addEventListener("pagehide",leave);
 const begin=(r,h)=>{
  const id=++epoch;
  modal(h,par("正在读取本机状态…"));
  return ()=>id===epoch&&dialog.open&&same(r);
 };
 dialog.addEventListener("close",()=>{if(live?.file){leave();say("传输已停止。若已发完，请核对接收记录。")}else live?.term?.focus()});
 function record(item,root){
  const f=item.file,path=root+(root.includes("\\")?"\\":"/")+item.folder;
  const cp=button("复制目录",async()=>{await navigator.clipboard.writeText(path);cp.textContent="已复制"});
  const detail=make("details","received");
  const header=make("summary","",f.name+"　"+unit(f.size));
  detail.append(header,par(fmt(item.at)),make("code","",path),make("code","","SHA-256  "+f.sha256),cp);
  return detail;
 }
 const path20=v=>v==="ice"?"P2P 直连":v==="direct"?"私网直连":"加密中继";
 async function manager20(){
  const r=peer;if(!r)return;
  if(live&&!live.done){say("请先挂起终端或等待传输完成。");return}
  const ok=begin(r,"双栏文件"),wrap=make("div","deck20"),grid=make("div","grid20");
  const state=make("b","","正在读取共享目录"),note=make("span","","请选择一侧的文件"),route=make("small","","正在核对设备"),bar=make("progress");
  bar.max=100;bar.value=0;
  const go=button("选择文件后传输",run,"primary"),cancel=button("暂停",()=>{paused=true;cancel.textContent="正在保存进度"});
  const band=stack("band20",stack("copy20",route,state,bar,note),cancel,go);
  let chosen=null,running=false,paused=false;cancel.hidden=true;go.disabled=true;
  const panes=[];
  const alive=()=>ok()&&wrap.isConnected;
  const queue=[],queueText=make("small","jobs21"),stats=make("div","probe21");
  let total=0,drag=null,readers=0,skipped=0,versions=0;
  function pick(p,f){
   if(running)return;
   if(readers&&p.pending)return;
   if(queue.some(x=>x.mode)){note.textContent="请先完成或清空目录同步";return}
   const key=JSON.stringify([p.local,p.dir,f.name]);
   const pos=queue.findIndex(x=>x.key===key);
   if(pos>=0){queue.splice(pos,1)}
   else queue.push({p,f,key,dir:p.dir,offset:0,hash:""});
   total=queue.length;skipped=versions=0;sync();
  }
  function sync(){
   chosen=queue[0]||null;go.hidden=!chosen;go.disabled=!chosen;
   for(const n of grid.querySelectorAll(".item20")){
    const i=queue.findIndex(t=>n.dataset.key===t.key);
    n.setAttribute("aria-pressed",String(i>=0));
    if(n.querySelector(".check21"))n.querySelector(".check21").textContent=i>=0?String(i+1):"";
   }
   queueText.textContent=chosen?(total-queue.length+1)+" / "+total+"　·　"+(queue.length===1?"最后一个文件":"接下来　"+queue[1].f.name):"";
   if(!chosen){state.textContent="选择文件加入队列";route.textContent="双向传输";note.textContent="点选多项或拖到另一栏，确认后传入收件目录";bar.value=0;return}
   const {f,p,offset}=chosen;state.textContent=f.name;state.title=f.name;
   bar.value=f.size?Math.floor(offset*1000/f.size)/10:0;
   route.textContent=p.local?"本机  →  "+title(r):title(r)+"  →  本机";
   go.textContent=chosen.mode?"确认同步 · "+queue.length:queue.length>1?"开始队列 · "+queue.length:p.local?"发送到对方 →":"← 下载到本机";
   note.textContent=chosen.mode?chosen.dir+" · 同名变化存入 .versions，不覆盖、不删除":unit(f.size)+"　·　"+(chosen.dir||"共享根目录")+"　·　自动查找断点";
  }
  async function run(){
   if(!chosen||running||!alive())return;
   if(readers){note.textContent="目录正在刷新，请稍后再开始";return}
   const x=chosen,{p,f}=x;let advance=false;
   running=true;paused=false;cancel.hidden=false;cancel.textContent="暂停";go.hidden=true;
   const controls=[...wrap.querySelectorAll("button")].filter(n=>n!==cancel&&n!==go&&!n.disabled);
   controls.forEach(n=>n.disabled=true);
   try{
    let fail=0;
    while(alive()&&!paused){
     note.textContent=(p.local?"正在发送":"正在下载")+"　"+unit(x.offset)+" / "+unit(f.size)+"　·　分段校验中";
     let v;
     try{v=await send(r,"files20",{scope:p.local?"put":"get",label:f.name,after:f.size,resource:x.hash,capability:x.dir,request_id:x.mode||""})}
     catch(e){
      if(!["remote_unavailable","send_unconfirmed_check_receive_first","Failed to fetch"].includes(e.message)||++fail>3)throw e;
      note.textContent="连接中断，正在重新连接 "+fail+" / 3";await new Promise(done=>setTimeout(done,1500*fail));continue;
     }
     if(!alive())return;
     fail=0;route.textContent=path20(v.route)+"  /  "+(p.local?"本机  →  "+title(r):title(r)+"  →  本机");
     x.hash=v.sha256;x.offset=v.offset;bar.value=v.done?100:Math.floor(x.offset*1000/f.size)/10;
     if(v.done){
      if(v.skipped)skipped++;if(v.changed&&!v.skipped)versions++;
      note.textContent="已保存 · "+unit(f.size)+" · SHA-256 一致"+(p.local?"":" · 返回接收记录查看路径");
      state.title=f.name+"  SHA-256 "+v.sha256;queue.shift();sync();advance=queue.length>0&&!paused;if(!queue.length){state.textContent=f.name;route.textContent=path20(v.route)+" · "+total+" 项已完成";bar.value=100;note.textContent=x.mode?"同步完成 · "+(total-skipped)+" 项写入，"+skipped+" 项未变，"+versions+" 项另存版本":"已保存 · "+unit(f.size)+" · SHA-256 一致"}return;
     }
     await new Promise(done=>setTimeout(done,1200));
    }
    note.textContent="已暂停 "+bar.value+"%　"+unit(x.offset)+" / "+unit(f.size)+"　·　断点保留 24 小时";
   }catch(e){note.textContent=reason(e)}
   finally{running=false;cancel.hidden=true;controls.forEach(n=>n.disabled=false);if(advance){const next=chosen;running=true;go.hidden=true;controls.forEach(n=>n.disabled=true);setTimeout(()=>{running=false;controls.forEach(n=>n.disabled=false);if(next===queue[0]&&alive())run()},1300)}else if(chosen){go.hidden=false;go.textContent=chosen.p.local?"继续发送 →":"← 继续下载"}}
  }
  function pane(local){
   const body=make("div","body20"),query=make("input"),count=make("span"),caption=make("small");
   const p={local,dir:"",page:0,bin:false},label=local?"本机":title(r);panes.push(p);
   const crumb=make("div","crumb21"),actions=make("div","actions21"),edit=make("div","edit21");
   edit.hidden=true;
   const head=stack("cap20",icon(local?"laptop":"server"),stack("",make("b","",label),caption),count);
   query.placeholder="筛选本页";query.setAttribute("aria-label",label+"筛选文件");
   const sort=button("名称 ↑",()=>{sorting=(sorting+1)%3;sort.textContent=["名称 ↑","修改时间","大小 ↓"][sorting];draw()});
   const panel=stack("pane20",head,crumb,stack("filter20",query,sort,button("刷新",()=>read())),edit,body,actions);
   let data,sorting=0;
   panel.ondragover=e=>{if(drag&&drag.p!==p){e.preventDefault();panel.classList.add("drop21")}};
   panel.ondragleave=()=>panel.classList.remove("drop21");
   panel.ondrop=e=>{e.preventDefault();panel.classList.remove("drop21");if(drag&&drag.p!==p&&!queue.some(x=>x.f===drag.f))pick(drag.p,drag.f);drag=null};
   grid.append(panel);
   const request=(scope,params={})=>send(r,"tree21",{request_id:local?"local":"remote",capability:p.dir,scope,count:p.page,...params});
   async function change(scope,f){
    if(running||readers)return;
    const msg={mkdir:"新建文件夹",rename:"重命名",trash:"移入本目录的回收站",restore:"还原到原目录",move:"移动到共享目录内的路径"}[scope];
    const field=make("input");field.placeholder=scope==="move"?"例：项目/交付，留空为根目录":"输入名称";
    if(scope==="rename")field.value=f.name;
    const needs=!["trash","restore"].includes(scope);
    const confirm=button("确认",async()=>{
     if(running||readers)return;
     if(needs&&!field.value.trim()&&scope!=="move")return;
     readers++;
     try{
      await request(scope,{label:f?.name||field.value.trim(),resource:field.value.trim()});
      edit.hidden=true;queue.splice(0);sync();p.page=0;
     }catch(e){edit.append(par("操作未确认。请检查权限和同名项，刷新核对。"));return}
     finally{readers--}
     await read();
    },scope==="trash"?"danger":"primary");
    edit.hidden=false;
    edit.replaceChildren(make("b","",msg+"　"+(f?.name||"")),...(needs?[field]:[]),group(button("取消",()=>edit.hidden=true),confirm));
    if(needs){field.focus();field.select()}
   }
   function options(f){
    if(p.bin)return change("restore",f);
    edit.hidden=false;
    edit.replaceChildren(make("b","",f.name),group(button("重命名",()=>change("rename",f)),...(data.tree?[button("移动",()=>change("move",f))]:[]),button("回收",()=>change("trash",f),"danger"),button("取消",()=>edit.hidden=true)));
   }
   async function scan(){
    if(readers||running||!p.dir||p.bin)return;
    if(queue.length){note.textContent="请先完成或清空当前队列";return}
    const pending=[],dirs=[p.dir],seen=new Set();
    readers++;let bytes=0;running=true;go.hidden=true;
    try{
     for(let i=0;i<dirs.length;i++){
      const folder=dirs[i];let found=false;
      for(let page=0;page<5;page++){
       if(!alive())return;
       state.textContent="正在核对  "+folder;note.textContent="读取可共享项目，不含隐藏文件、链接和回收站";
       const v=await request("list",{capability:folder,count:page});
       if(!v.tree)throw Error();
       for(const f of v.items.sort((a,b)=>a.name.localeCompare(b.name,"zh",{numeric:true}))){
        const full=folder+"/"+f.name;
        if(seen.has(full)||seen.size>=200)throw Error();
        seen.add(full);found=true;
        if(f.folder)dirs.push(full);
        else{bytes+=f.size;pending.push({p,f,key:JSON.stringify([local,folder,f.name]),dir:folder,mode:"sync22",offset:0,hash:""})}
       }
       if(!v.more)break;
       if(page===4)throw Error()
      }
      if(!found)pending.push({p,f:{name:"Empty folder",size:0},key:JSON.stringify([local,folder,null]),dir:folder,mode:"empty22",offset:0,hash:""});
     }
     if(!alive()||pending.length>200||bytes>4*1024**3)throw Error();
     const g=await send(r,"info");
     if(!alive())return;
     queue.push(...pending);total=queue.length;skipped=versions=0;sync();
     const sep=g.inbox.includes(String.fromCharCode(92))?String.fromCharCode(92):"/";
     const dest=local?"对方的专属收件目录":[g.inbox,g.syncFolder,...p.dir.split("/")].join(sep);
     queueText.textContent="待同步 "+pending.length+" 项　→　"+dest;
     queueText.title=dest;
     state.textContent=p.dir+"  ·  "+dirs.length+" 个目录　"+unit(bytes);
     note.textContent="普通文件与空目录 · 变更另存，不覆盖、不删除";
    }catch{state.textContent="目录未加入队列";note.textContent="请检查连接与权限。每批最多 200 项、4 GiB，目录最多 12 层。"}
    finally{readers--;running=false}
   }
   function draw(){
    if(!data)return;body.replaceChildren();
    const list=data.items.filter(f=>f.name.toLowerCase().includes(query.value.trim().toLowerCase())).sort((a,b)=>Number(b.folder)-Number(a.folder)||(sorting===1?b.modified-a.modified:sorting===2?b.size-a.size:a.name.localeCompare(b.name,"zh",{numeric:true})));
    count.textContent=list.length+" 项";
    body.onscroll=()=>{count.textContent=list.length+" 项"+(body.scrollTop+body.clientHeight<body.scrollHeight-10?" ↓":"")};
    requestAnimationFrame(()=>body.onscroll());
    for(const f of list){
     const row=button("",()=>p.bin?options(f):f.folder?read([p.dir,f.name].filter(Boolean).join("/")):pick(p,f),"item20");
     row.title=f.name;row.dataset.key=JSON.stringify([local,p.dir,f.name]);
     const ext=f.name.includes(".")?f.name.split(".").pop().slice(0,4).toUpperCase():"FILE";
     row.append(f.folder?icon("folder"):make("i","",ext),stack("",make("b","",f.name),make("small","",fmt(f.modified))),make("span","",f.folder?"文件夹":unit(f.size)));
     if(!p.bin&&!f.folder){row.draggable=true;row.ondragstart=e=>{drag={p,f};e.dataTransfer.setData("text/plain","Link")};row.ondragend=()=>{drag=null;for(const el of grid.children)el.classList.remove("drop21")};row.append(make("em","check21"))}
     const groupRow=stack("line21",row);
     if(data.manage){const more=button(p.bin?"还原":"•••",()=>options(f),"dots21");more.setAttribute("aria-label","管理 "+f.name);groupRow.append(more)}
     body.append(groupRow);
    }
    if(!list.length)body.append(par(data.items.length?"没有匹配的文件":p.bin?"本目录的回收站为空。":local?"将文件放入上方共享目录后刷新。":"此目录暂无可下载文件。"));
    if(!running)sync();
   }
   async function read(dir=p.dir,bin=p.bin,page=p.page){
    if(running||p.pending)return;
    p.pending=true;readers++;edit.hidden=true;query.value="";data=null;
    p.page=dir===p.dir&&bin===p.bin?page:0;p.dir=dir;p.bin=bin;
    crumb.replaceChildren(button("共享",()=>read("",false,0),"link"));
    let path="";
    for(const part of dir.split("/").filter(Boolean)){path=path?path+"/"+part:part;const here=path;crumb.append(make("span","","/"),button(part,()=>read(here,false,0),"link"))}
    if(bin)crumb.append(make("span","","/ 回收站"));
    if(dir||bin)crumb.prepend(button("返回",()=>read(bin?dir:dir.split("/").slice(0,-1).join("/"),false,0),"link"));
    body.replaceChildren(par("正在读取…"));actions.replaceChildren();count.textContent="";caption.textContent=local?"仅此设备可见":"对方授权的共享目录";
    try{
     const v=await request(bin?"bin":"list");if(!alive())return;
     data=v;
     if(v.directory){caption.title=v.directory;caption.replaceChildren(button("复制目录路径",()=>navigator.clipboard.writeText(v.directory).then(()=>say("目录已复制")),"link"))}
     if(!local){stats.textContent=path20(v.route);stats.title="最近一次目录请求"}
     if(v.manage){if(!bin&&v.tree)actions.append(button("＋ 文件夹",()=>change("mkdir"),"link"));actions.append(button(bin?"退出回收站":"回收站",()=>read(dir,!bin,0),"link"))}
     else actions.append(make("span","","只读"));
     if(dir&&!bin&&v.tree&&!local)actions.prepend(button("后台同步",()=>{if(running||queue.length){note.textContent="请先完成或清空当前队列";return}watch23(r,dir)},"link"));
     if(dir&&!bin&&v.tree)actions.prepend(button("同步此目录",scan,"link"));
     if(p.page)actions.append(button("上一页",()=>read(dir,bin,p.page-1),"link"));
     if(v.more)actions.append(button("下一页",()=>read(dir,bin,p.page+1),"link"));
     if(!bin)actions.append(button("本页全选",()=>{for(const row of body.querySelectorAll('.item20[aria-pressed="false"]'))if(row.draggable)row.click()},"link"));
     draw();
    }catch(e){body.replaceChildren(par(local?"请先在访问授权里开启「读取专属共享目录」。":"对方目录未接通，请确认 2.1 版和共享权限。"),...(local?[button("访问授权",permissions)]:[]))}
    finally{p.pending=false;readers--}
   }
   query.oninput=draw;return read();
  }
  const foot=stack("foot20",stats,button("测量质量",async()=>{
   if(readers||running)return;
   readers++;stats.textContent="正在测量…";
   try{const v=await send(r,"quality21",{scope:"test"});stats.textContent=path20(v.route)+" · "+median21(v.samples)+" ms"}catch(e){stats.textContent=reason(e)}finally{readers--}
  },"link"),button("清空队列",()=>{if(!running){queue.splice(0);sync();queueText.title=""}},"link"),button("接收记录",files,"link"));
  band.firstChild.append(queueText);
  wrap.append(grid,band,foot);
  modal("双栏文件",wrap);
  await Promise.all([pane(true),pane(false)]);
 }
 const median21=values=>([...values].sort((a,b)=>a-b)[2]/1000).toFixed(1);
 $("quality21").onclick=async()=>{
  const r=peer;if(!r)return;
  const ok=begin(r,"连接质量");
  const show=v=>{
   const stamp=v.at?fmt(v.at):"尚无连接样本";
   const path=v.route?path20(v.route):"等待检查";
   const detail=make("div","detail21");
   const samples=v.samples;
   const hero=stack("signal21",make("small","",path+"　·　"+stamp),make("b","",samples?median21(samples)+" ms":"等待测量"));
   if(samples){
    const spark=make("div","spark21"),max=Math.max(1,...samples);
    for(const x of samples){const bar=make("i");bar.style.height=(6+x/max*43)+"px";bar.title=(x/1000).toFixed(2)+" ms";spark.append(bar)}
    hero.append(spark,make("small","","5 次往返的中位数 · 建连 "+v.setup+" ms"));
   }
   detail.append(hero);
   for(const [label,val] of [["直连 / 中继",v.direct+" / "+v.relay],["连接失败",v.failures+" 次"],["发送 / 接收",unit(v.sent)+" / "+unit(v.received)],["最近分段速率",v.speed?unit(v.speed)+"/s":"尚无传输"],["自动选路",v.cooldown?"约 "+v.cooldown+" 秒后重试直连":"可重新检测"]])detail.append(stack("metric21",make("span","",label),make("b","",val)));
   if(v.history?.length){
     detail.append(make("b","","近期测量 · 中位延迟 / 极差"));
     for(const x of v.history.slice().reverse())detail.append(stack("metric21",make("span","",fmt(x.at)+" · "+path20(x.route)),make("b","",(x.rtt/1000).toFixed(1)+" / "+(x.spread/1000).toFixed(1)+" ms")));
   }
   modal("连接质量",make("b","",title(r)),detail,par("统计本次后台运行期间由本机发起的连接和分段传输。手动测量会重新尝试已启用的路径。"),group(button("连接方式",routeSettings),button("测量质量",async()=>{const data=await send(r,"quality21",{scope:"test"});if(ok())show(data)},"primary")));
  };
  try{const v=await send(r,"quality21",{scope:"info"});if(ok())show(v)}catch(e){if(ok())modal("连接质量",par(reason(e)))}
 };
 async function watch23(r,dir=""){
  const ok=begin(r,"后台同步");
  try{
   const v=await send(r,"watch23",{scope:"status"});if(!ok())return;
   const back=button("返回双栏",manager20);
   if(v.active){
    const change=(label,scope,style)=>button(label,async()=>{
     await send(r,"watch23",{scope,id:v.id});if(!ok())return;
     if(scope==="stop"){say("后台同步已停止");files()}else await watch23(r);
    },style);
    const stop=change("停止同步","stop","danger");
    if(v.state==="invalid"){
     modal("后台同步",par("无法读取已保存的目录。请停止同步，再重新选择共享目录。"),group(back,stop));return;
    }
    const detail={pending:"已排队",running:"正在同步",paused:"已暂停，已接收的文件仍在本机",ok:"已完成",retry:"连接中断，将自动重试",limit:"达到目录或流量上限",offline:"对方暂时离线",denied:"请核对配对状态和对方的共享授权",busy:"设备正在传输其他文件"};
    const controls=[back,button("刷新状态",()=>watch23(r))];
    if(v.state==="paused")controls.push(change("继续同步","resume","primary"));
    else{
      if(!["pending","running","limit"].includes(v.state)&&v.due>Date.now()/1000)controls.push(change("立即同步","now","primary"));
      controls.push(change("暂停同步","pause"));
    }
    const next=["paused","pending","running"].includes(v.state)?"":v.due>=v.until?" · 有效期内无后续检查":v.due>Date.now()/1000?" · 下次检查 "+fmt(v.due):" · 等待检查";
    modal("后台同步",make("b","filename",title(r)+"  /  "+v.directory+(v.both?" · 双向增量":" · 仅接收")),par((detail[v.state]||"请刷新状态")+next),
     par((v.last?"上次完成 "+fmt(v.last)+" · ":"")+"累计写入 "+v.received+" 项 · 另存 "+v.conflicts+" 个版本"),
     par("接收目录 "+v.folder+" · 冲突副本保存在 .versions 子目录。停止后保留本机已收文件。"),
     par("最晚于 "+fmt(v.until)+" 停止"),group(...controls,stop));return;
   }
   if(!dir){modal("后台同步",par("尚未开启。在对方的共享子目录中选择「后台同步」。"),back);return}
   const [row,minutes]=select("自动停止",{"1440":"1 天","10080":"7 天","43200":"30 天"});
   const [mode,direction]=select("同步方向",{"receive":"仅接收","both27":"双向增量"});
   modal("后台同步",make("b","filename",title(r)+"  /  "+dir),mode,
   par("每 5 分钟检查一次，包含此后新增的可共享文件。相同内容跳过，同名改动保留两份，不同步删除。"),
   par("双向会发送本机专属共享区的同名子目录，双方各自收件。需本机授权共享子目录和分段传输，对方允许接收目录。双方后台需在线。"),row,
   group(back,button("确认开启",async()=>{await send(r,"watch23",{scope:"start",capability:dir,request_id:direction.value==="both27"?"both27":"",minutes:Number(minutes.value)});if(ok())watch23(r)},"primary")));
  }catch(e){if(ok())modal("后台同步",par(reason(e)),button("返回双栏",manager20))}
 }
 async function files(){
  const r=peer;if(!r)return;
  const ok=begin(r,"文件传输");
  try{
   const g=await send(r,"info");if(!ok())return;
   const input=make("input");input.type="file";input.hidden=true;
   const sendBtn=button("选择文件",()=>input.click(),"primary");
   const busy=live&&!live.done;
   sendBtn.disabled=!!busy;
   input.onchange=()=>{
    if(!ok()||!input.files.length)return;
    const f=input.files[0];
    if(f.size>16777216){say("请使用双栏文件传输。");$("error").hidden=false;$("error").textContent="大文件请放入专属共享目录，使用双栏文件。";input.value="";return}
    modal("确认发送",par("本机 → "+title(r)),make("code","",f.name+"　"+unit(f.size)),
     par("文件将保存在对方的下载目录。传输期间请保持双方在线。"),
     group(button("返回",files),button("发送文件",()=>upload(r,f),"primary")));
   };
   const records=make("div"),filter=make("input");
   filter.placeholder="查找最近十个文件的名称或摘要";
   let size=false;
   const sort=button("按大小",()=>{size=!size;sort.textContent=size?"按时间":"按大小";draw()});
   function draw(){
    const key=filter.value.trim().toLowerCase();
    const list=g.files.filter(x=>(x.file.name+" "+x.file.sha256).toLowerCase().includes(key));
    if(size)list.sort((a,b)=>b.file.size-a.file.size);
    records.replaceChildren(par(list.length+" 个文件 · "+unit(list.reduce((total,x)=>total+x.file.size,0))), ...list.map(f=>record(f,g.inbox)));
   }
   filter.oninput=draw;draw();
   const browse=button("浏览对方共享",browse19);browse.disabled=!!busy;
   modal("文件传输",group(button("双栏文件",manager20,"primary"),browse,button("后台同步",()=>watch23(r))),stack("entry",make("b","","发送给 "+title(r)),input,sendBtn),
    par(busy?"请先断开当前终端，再向这台主机发送文件。":"单个文件最多 16 MiB，发送后等待对端保存回执。"),
    make("h3","","从这台主机收到的文件"),make("code","",g.inbox),
    ...(g.files.length?[filter,sort,records]:[par("尚未收到文件。要允许对方发送，请在本机开启接收权限。")]),
    button("管理访问授权",permissions));
  }catch(e){if(ok())modal("文件传输",par(reason(e)),button("重试",files))}
 }
 async function upload(r,f){
  if(live?.done)leave();
  if(!same(r)||live)return;
  const x=live={r,file:true}, p=make("progress"),state=par("正在校验文件…");
  p.max=f.size||1;p.value=0;
  modal("本机  →  "+title(r),make("b","filename",f.name),p,state,button("取消传输",()=>{leave();dialog.close();say("传输已停止。若已发完，请核对接收记录。")}));
  try{
   const data=new Uint8Array(await f.arrayBuffer());
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),v=>v.toString(16).padStart(2,"0")).join("");
   if(live!==x)return;
   state.textContent="正在连接对端…";
   const v=await send(r,"open",{scope:"files",label:f.name,after:f.size,resource:digest});x.id=v.id;
   if(live!==x){close(x);return}
   for(let i=0;i<f.size;i+=4096){
    const a=await send(r,"io",{id:x.id,after:i,request_id:encode(data.subarray(i,i+4096))});
    if(live!==x)return;
    p.value=a.offset;state.textContent=unit(a.offset)+" / "+unit(f.size);
   }
   state.textContent="正在等待对方写入磁盘并核对 SHA-256…";
   const ack=await send(r,"io",{id:x.id,after:f.size,scope:"finish"});
   if(live!==x)return;
   if(!ack.saved||ack.bytes!==f.size||ack.sha256!==digest)throw Error("file_not_confirmed");
   modal("对端已保存",par(title(r)+" 已核对 "+unit(f.size)+" 文件。"),make("b","filename",f.name),make("code","","SHA-256  "+digest),button("完成",()=>dialog.close(),"primary"));
  }catch(e){if(live===x)modal("传输未确认",par(reason(e)),button("查看文件",files))}
  finally{close(x);if(live===x)live=null}
 }
 $("files").onclick=files;
 async function routeSettings(){
  const r=peer;if(!r)return;
  const ok=begin(r,"连接方式"),g=await send(r,"info");if(!ok())return;
  const [a,local]=field("本机的私网 IPv4","例如 192.168.1.10",g.localip==="auto"?"":g.localip||"");
  const [b,other]=field("这台配对设备的私网 IPv4","例如 192.168.1.20",g.remoteip==="auto"?"":g.remoteip||"");
  async function apply(label,resource){
   if(!ok())return;
   await send(r,"route",{label,resource});
   if(ok()){dialog.close();say(resource==="auto"?"已开启自动选路":resource?"下次连接将优先尝试私网直连":"已恢复仅使用中继")}
  }
  modal("连接方式",make("b","",title(r)),par("自动选路需在双方分别开启。通过 Cloudflare STUN 获取网络候选地址，与已配对设备交换 IP。无法直连时使用加密中继。更改设置会断开当前访问。"),button("自动选路 · ICE 直连优先",()=>apply("auto","auto"),"primary"),par("默认使用加密中继。在两台设备上互填私网地址并保存，即可优先直连。请只填写自己管理的设备地址。"),a,b,
   par("在已授权设备上仅监听指定的本机地址，只接受所填来源。直连不可达时改用中继；身份核验失败时停止。变更会中断当前访问。"),
   group(button("仅用中继",()=>apply("","")),button("优先直连",async()=>{
    if(!local.value.trim()||!other.value.trim())throw Error("invalid_message_or_parameters");
    await apply(local.value.trim(),other.value.trim());
   },"primary")));
 }
 async function clipboard(){
  const r=peer;if(!r)return;
  const ok=begin(r,"跨设备剪贴板"),g=await send(r,"info");if(!ok())return;
  const box=make("textarea","paste19");box.placeholder="在这里粘贴文本，确认后发送";box.spellcheck=false;box.maxLength=4096;
  const items=[make("b","","发送到 "+title(r)),box,par("只发送上方文本，最多 4 KiB。对方须单独授权，在 5 分钟内主动复制。")];
  const action=button("发送文本",async()=>{
   const data=new TextEncoder().encode(box.value);
   if(!data.length||data.length>4096){box.setCustomValidity("文本需为 1 至 4096 字节");box.reportValidity();return}
   try{
    const v=await send(r,"extra",{scope:"clip",request_id:encode(data)});
    if(ok()&&v.received)modal("对端已接收",par(title(r)+" 可以在剪贴板预览中复制。"),button("完成",()=>dialog.close(),"primary"));
   }catch(e){if(ok())alertAt($("error"),reason(e))}
  },"primary");
  box.oninput=()=>box.setCustomValidity("");
  items.push(action,make("h3","","来自 "+title(r)));
  if(g.clip){
   const preview=make("code","clipText19",g.clip);
   const remove=async()=>{await send(r,"extra",{scope:"clear"});if(ok())await clipboard()};
   const copy=button("复制到本机",async()=>{
    if(g.clipUntil*1000<=Date.now()){await clipboard();return}
    const fresh=await send(r,"info");
    if(!ok()||fresh.clip!==g.clip||fresh.clipUntil!==g.clipUntil){if(ok())await clipboard();return}
    try{await navigator.clipboard.writeText(g.clip);copy.textContent="已复制"}catch{selectText(preview);copy.textContent="请按 Ctrl+C"}
   });
   items.push(preview,group(copy,button("清空",remove)));
   const timer=setTimeout(()=>{preview.textContent="已过期";copy.disabled=true},Math.max(0,g.clipUntil*1000-Date.now()));
   dialog.addEventListener("close",()=>{clearTimeout(timer);preview.textContent="";box.value=""},{once:true});
  }else items.push(par("没有待复制的文本。"));
  items.push(group(button("刷新收件",clipboard),button("管理访问授权",permissions)));
  modal("跨设备剪贴板",...items);
 }
 $("clip19").onclick=()=>clipboard().catch(e=>alertAt($("error"),reason(e)));
 async function browse19(){
  const r=peer;if(!r)return;
  const ok=begin(r,"对方共享");
  try{
   const v=await send(r,"extra",{scope:"list"});if(!ok())return;
   const body=make("div","pull19"),query=make("input");
   query.placeholder="搜索共享文件";
   const rows=()=>body.replaceChildren(...v.files.filter(x=>x.name.toLowerCase().includes(query.value.trim().toLowerCase())).map(f=>{
    const get=button("下载",async()=>{
     if(!ok())return;
     get.textContent="接收中…";
     try{
      const result=await send(r,"extra",{scope:"pull",label:f.name,after:f.size});
      if(ok()&&result.saved)modal("已保存到本机",make("b","filename",f.name),par("已核对文件内容 · "+unit(f.size)),make("code","","SHA-256  "+result.sha256),button("查看接收目录",files,"primary"));
     }catch(e){if(ok()){get.textContent="重试";alertAt($("error"),reason(e))}}
    });
    return stack("entry",make("b","filename",f.name+" · "+unit(f.size)),get);
   }));
   query.oninput=rows;rows();
   modal("对方共享",make("b","",title(r)+" · "+path20(v.route)),par(v.files.length?"显示专属共享目录前 256 项中可下载的普通文件。":"共享目录内暂无可下载文件。"),query,body,button("返回文件",files));
  }catch(e){if(ok())modal("无法浏览共享",par(reason(e)),button("返回文件",files))}
 }
 async function permissions(){
  const r=peer;if(!r)return;
  const ok=begin(r,"访问授权");
  try{
   const g=await send(r,"info");if(!ok())return;
   const scopes={files:"接收文件",share:"读取专属共享目录",clip:"接收剪贴板文本",terminal:"远程终端",tabs:"持久终端",large:"分段传输",desktop:"远程桌面",tree:"浏览子目录",manage:"管理共享文件",folders:"接收目录同步"};
   const blocks=[make("h3","",title(r)+" → 本机"),par("只设置对方能在本机做什么。更改授权会断开当前访问。")];
   if(g.enabled){
    blocks.push(make("b","",scope19(g.scope)+"　·　"+(g.active?"使用中":g.ready?"等待连接":"正在连接中继")),par("有效至 "+fmt(g.until)),
     button("立即撤销并断开",async()=>{await send(r,"revoke",{id:g.id});if(ok())await permissions()},"danger"));
   }else blocks.push(par("当前未授权，配对后仍可收发消息。"));
   blocks.push(button(g.localip==="auto"?"连接方式 · 自动选路":g.localip?"连接方式 · 优先直连":"连接方式 · 加密中继",routeSettings));
   if(!g.fresh){modal("访问授权",...blocks,par("等待通讯录同步后再授权。"),button("刷新",permissions));return}
   const [b,minutes]=select("有效期",{"15":"15 分钟","1440":"1 天","129600":"90 天","525600":"365 天"});
   const detail=make("div","sshSetup"),controls=make("div","scope19");
   const selected=()=>Array.from(controls.querySelectorAll("input:checked"),x=>x.value);
   function update(){
    const keys=selected();detail.replaceChildren();
    if(keys.includes("files"))detail.append(par("对方可投递文件到 "+g.inbox+"。"));
    if(keys.includes("share"))detail.append(par("仅共享你放入此设备专属目录的普通文件。"+(g.share?"":"授权后显示目录。")));
    if(keys.includes("clip"))detail.append(par("文本只进入待复制区，5 分钟后清除。"));
    if(keys.includes("tree"))detail.append(par("允许浏览专属目录下的普通子目录，需勾选读取权限。"));
    if(keys.includes("folders"))detail.append(par("允许写入独立收件目录，需同时开启接收文件与分段传输。保留同名文件和旧版本。"));
    if(keys.includes("manage"))detail.append(par("允许在共享树内新建目录、移动、重命名和回收项目。请核对授权对象。"));
    if(keys.includes("tabs"))detail.append(par("需同时勾选远程终端。挂起时程序继续运行，最长 8 小时。"));
    if(keys.includes("large"))detail.append(par("配合接收文件或共享目录，允许分段收发单个最大 2 GiB 的文件。"));
    if(keys.includes("desktop"))detail.append(par("允许连接本机已开启的远程桌面服务，仍需登录系统。"));
    if(keys.includes("terminal")){
     const copy=button("复制专用公钥",async()=>{await navigator.clipboard.writeText(g.public_line);copy.textContent="公钥已复制"});
     detail.append(par("首次使用请确认本机 OpenSSH 已开启，将以下公钥作为单独一行加入当前用户的 ~/.ssh/authorized_keys。"),make("code","",g.public_line),copy,par("本机 SSH 指纹"),make("code","",g.pin));
    }
   }
   for(const [key,text] of Object.entries(scopes)){
    if((key==="terminal"||key==="tabs")&&!g.account)continue;
    const label=make("label"),x=make("input");
    x.type="checkbox";x.value=key;x.checked=!!g.enabled&&(g.scope==="both"?"files+terminal":g.scope).split("+").includes(key);
    x.onchange=update;label.append(x,text);controls.append(label);
   }
   update();
   const apply=button(g.enabled?"更改授权":"设置授权",()=>{
    const keys=selected();if(!keys.length){alertAt($("error"),"请至少选择一项权限。");return}
    if(keys.includes("folders")&&(!keys.includes("files")||!keys.includes("large")))return alertAt($("error"),"目录收件需要开启接收文件和分段传输。");
    if((keys.includes("tree")&&!keys.includes("share"))||(keys.includes("manage")&&!keys.includes("tree")))return alertAt($("error"),"请先选择读取专属共享目录与浏览子目录。");
    if(keys.includes("tabs")&&!keys.includes("terminal"))return alertAt($("error"),"请同时勾选远程终端。");
    if(keys.includes("large")&&!keys.includes("share")&&!keys.includes("files"))return alertAt($("error"),"请同时选择文件接收或共享。");
    const grant={id:g.id||"",scope:keys.join("+"),minutes:Number(minutes.value),resource:g.pin||"",label:g.account||""};
    modal("允许访问本机？",make("b","",title(r)+"　@"+r.name),
     par(keys.map(x=>scopes[x]).join("、")+"，"+minutes.selectedOptions[0].text+"内可反复连接。"),
     par(keys.includes("terminal")?"对方可操作本机的 "+g.account+" 账号，包括读写文件和运行程序。仅授权给你控制的设备。":"不开放终端。未选中的权限将关闭。"),
     group(button("返回",permissions),button("确认授权",async()=>{await send(r,"grant",grant);if(ok())await permissions()},"primary")));
   },"primary");
   modal("访问授权",...blocks,controls,b,detail,...(g.share?[make("code","",g.share),button("复制共享目录",()=>navigator.clipboard.writeText(g.share))]:[]),...(g.account?[]:[par("本机可发起远程终端。接受终端连接需要 Ubuntu 和已开启的 OpenSSH。")]),apply);
  }catch(e){if(ok())modal("访问授权",par(reason(e)),button("刷新",permissions))}
 }
 $("permit").onclick=permissions;
 return {select:selectPeer,leave,busy:()=>!!live};
}
