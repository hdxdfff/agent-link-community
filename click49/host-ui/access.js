"use strict";
function installAccess({$,api,make,button,modal,dialog,say,target,title,explain,group,stack,par,select,markSeen}){
 let peer=null, live=null, epoch=0;
 const send=(r,op,params={})=>api("access-"+op,{...target(r),...params});
 const unit=n=>n>=1048576?(n/1048576).toFixed(2)+" MiB":n>=1024?(n/1024).toFixed(1)+" KiB":n+" B";
 const fmt=n=>new Date(n*1000).toLocaleString("zh-CN",{hour12:false});
 const encode=b=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
 const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
 const reason=e=>({
  remote_unavailable:"未接通。请确认对端已运行 Host 0.2，并在「访问授权」中允许这台设备。若刚断开，请稍后重试。",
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
 async function terminal(){
  const r=peer;
  if(!r||live)return;
  const started=Date.now(),x=live={r};
  document.body.classList.add('chat');
  modes(true);$("terminal").classList.remove("active");
  $("terminalPeer").textContent="SSH  /  "+title(r);$("terminalPeer").title="@"+r.name;
  $("remoteClock").textContent="连接中";
  $("remoteState").textContent="正在核验通讯录中的设备身份与远端授权…";
  $("hangup").textContent="取消";$("expand").hidden=true;
  try{
   const result=await send(r,"open",{scope:"terminal"});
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
    const b=new TextEncoder().encode(text);
    if(b.length+pending.length>32768){end(x,"输入过长，已断开以免执行截断的内容。");return}
    const all=new Uint8Array(b.length+pending.length);all.set(pending);all.set(b,pending.length);pending=all;
   });
   term.focus();$("terminal").classList.add("active");
   const stop=started+result.limit*1000;
   const tick=()=>{const s=Math.max(0,Math.floor((stop-Date.now())/1000));$("remoteClock").textContent="剩余 "+Math.floor(s/60)+":"+String(s%60).padStart(2,"0");if(!s)end(x,"已到会话时限。请重新连接。")};
   x.timer=setInterval(tick,1000);tick();
   $("hangup").textContent="断开";$("expand").hidden=false;
   $("remoteState").textContent="端到端加密　·　输入直接发送到远端"+(innerWidth<550?"":"　·　Ctrl + Shift + C 复制选中内容");
   while(live===x&&!x.done){
    const q={id:x.id,after:offset,request_id:encode(pending.slice(0,4096)),...resize};
    resize=null;pending=pending.slice(4096);
    const v=await send(r,"io",q);
    if(live!==x||x.done)return;
    if(v.closed){end(x,"远程会话已结束，终端内容仅保留至退出本页。");return}
    offset=v.offset;
    if(v.data)await new Promise(resolve=>term.write(decode(v.data),resolve));
   }
  }catch(e){end(x,reason(e))}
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
    if(f.size>16777216){say("文件超过 16 MiB，请选择较小的文件。");$("error").hidden=false;$("error").textContent="单个文件上限 16 MiB。";input.value="";return}
    modal("确认发送",par("本机 → "+title(r)),make("code","",f.name+"　"+unit(f.size)),
     par("文件将保存在对方的下载目录。传输期间请保持双方在线。"),
     group(button("返回",files),button("发送文件",()=>upload(r,f),"primary")));
   };
   modal("文件传输",stack("entry",make("b","","发送给 "+title(r)),input,sendBtn),
    par(busy?"请先断开当前终端，再向这台主机发送文件。":"单个文件最多 16 MiB，发送后等待对端保存回执。"),
    make("h3","","从这台主机收到的文件"),make("code","",g.inbox),
    ...(g.files.length?g.files.map(f=>record(f,g.inbox)):[par("尚未收到文件。要允许对方发送，请在本机开启接收权限。")]),
    button("管理访问授权",permissions));
  }catch(e){if(ok())modal("文件传输",par(reason(e)),button("重试",files))}
 }
 async function upload(r,f){
  if(live?.done)leave();
  if(!same(r)||live)return;
  const x=live={r,file:true}, p=make("progress"),state=par("正在校验文件…");
  p.max=f.size||1;p.value=0;
  modal("发送至 "+title(r),make("b","filename",f.name),p,state,button("取消传输",()=>{leave();dialog.close();say("传输已停止。若已发完，请核对接收记录。")}));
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
 async function permissions(){
  const r=peer;if(!r)return;
  const ok=begin(r,"访问授权");
  try{
   const g=await send(r,"info");if(!ok())return;
   const scopes={files:"接收文件",terminal:"远程终端",both:"接收文件和远程终端"};
   const blocks=[make("h3","",title(r)+" → 本机"),par("这里只管理对方可以在本机做什么。")];
   if(g.enabled){
    blocks.push(make("b","",scopes[g.scope]+"　·　"+(g.active?"使用中":g.ready?"等待连接":"正在连接中继")),par("有效至 "+fmt(g.until)),
     button("立即撤销并断开",async()=>{await send(r,"revoke",{id:g.id});if(ok())await permissions()},"danger"));
   }else blocks.push(par("当前未授权，双方仍可收发消息。"));
   if(!g.fresh){modal("访问授权",...blocks,par("请等待通讯录同步后再授权。"),button("刷新",permissions));return}
   const [a,scope]=select("允许对方",g.account?scopes:{files:scopes.files});
   const [b,minutes]=select("有效期",{"15":"15 分钟","1440":"1 天","129600":"90 天","525600":"365 天"});
   if(g.enabled&&(g.scope==="files"||g.account))scope.value=g.scope;
   const detail=make("div","sshSetup");
   scope.onchange=()=>{
    detail.replaceChildren();
    if(scope.value==="files"){detail.append(par("文件只写入 "+g.inbox+"，不会自动打开。"));return}
    const copy=button("复制专用公钥",async()=>{await navigator.clipboard.writeText(g.public_line);copy.textContent="公钥已复制"});
    detail.append(par("首次使用请确认本机 OpenSSH 已开启，将以下公钥作为单独一行加入当前用户的 ~/.ssh/authorized_keys。"),
     make("code","",g.public_line),copy,par("本机 SSH 指纹"),make("code","",g.pin));
   };
   scope.onchange();
   const apply=button(g.enabled?"更改授权":"设置授权",()=>{
    const grant={id:g.id||"",scope:scope.value,minutes:Number(minutes.value),resource:g.pin||"",label:g.account||""};
    modal("允许访问本机？",make("b","",title(r)+"　@"+r.name),
     par(scopes[grant.scope]+"，"+minutes.selectedOptions[0].text+"内可反复连接。更改授权会中断已有会话。"),
     par(grant.scope==="files"?"对方能向本机投递文件，无法浏览本机目录。":"对方可操作本机的 "+g.account+" 账号，包括读写该用户的文件、运行程序。仅授权给你控制的设备。"),
     group(button("返回",permissions),button("确认授权",async()=>{await send(r,"grant",grant);if(ok())await permissions()},"primary")));
   },"primary");
   modal("访问授权",...blocks,stack("split",a,b),detail,...(g.account?[]:[par("本机可发起远程终端。接受终端连接需要 Ubuntu 和已开启的 OpenSSH。")]),apply);
  }catch(e){if(ok())modal("访问授权",par(reason(e)),button("刷新",permissions))}
 }
 $("permit").onclick=permissions;
 return {select:selectPeer,leave,busy:()=>!!live};
}
