"use strict";
function installAccess({scope19,field,selectText,alertAt,$,api,make,button,modal,dialog,say,target,title,explain,group,stack,par,select,markSeen}){
 let peer=null, live=null, epoch=0;
 const send=(r,op,params={})=>api("access-"+op,{...target(r),...params});
 const unit=n=>n>=1048576?(n/1048576).toFixed(2)+" MiB":n>=1024?(n/1024).toFixed(1)+" KiB":n+" B";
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
   const result=await send(r,"open",{scope:"terminal19"});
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
    if(x.retry)return;const b=new TextEncoder().encode(text);
    if(b.length+pending.length>32768){end(x,"输入过长，已断开以免执行截断的内容。");return}
    const all=new Uint8Array(b.length+pending.length);all.set(pending);all.set(b,pending.length);pending=all;
   });
   term.focus();$("terminal").classList.add("active");
   const stop=started+result.limit*1000;
   const tick=()=>{const s=Math.max(0,Math.floor((stop-Date.now())/1000));$("remoteClock").textContent="剩余 "+Math.floor(s/60)+":"+String(s%60).padStart(2,"0");if(!s)end(x,"已到会话时限。请重新连接。")};
   x.timer=setInterval(tick,1000);tick();
   $("hangup").textContent="断开";$("expand").hidden=false;
   $("remoteState").textContent=""+(result.route==="direct"?"私网直连":"加密中继")+"　·　输入直接发送到远端"+(innerWidth<550?"":"　·　Ctrl + Shift + C 复制选中内容");
   while(live===x&&!x.done){
    const q={id:x.id,after:offset,request_id:encode(pending.slice(0,4096)),...resize};
    resize=null;pending=pending.slice(4096);
    let v;
    try{v=await send(r,"io",q)}catch(e){
     if(!["remote_unavailable","send_unconfirmed_check_receive_first","Failed to fetch"].includes(e.message))throw e;
     v={closed:true};
    }
    if(live!==x||x.done)return;
    if(v.closed){
     pending=new Uint8Array();x.retry=true;term.options.disableStdin=true;
     $("remoteState").textContent="连接中断 · 正在恢复原会话，不重发输入…";
     x.id="";
     const deadline=Math.min(stop,Date.now()+55000);
     for(let wait=1200;live===x&&!x.done&&Date.now()<deadline;wait=Math.min(wait*1.7,6500)){
      await new Promise(resolve=>setTimeout(resolve,wait));
      if(live!==x||x.done)return;
      try{
       const next=await send(r,"open",{scope:"resume19",request_id:result.ticket});
       x.id=next.id;
       if(live!==x||x.done){close(x);return}
       offset=0;size();x.retry=false;term.options.disableStdin=false;
       $("remoteState").textContent="已恢复原会话 · "+(next.route==="direct"?"私网直连":"加密中继")+" · 请核对上一条输入";
       term.focus();break;
      }catch(e){if(!["remote_unavailable","pairing_or_device_set_changed"].includes(e.message))break}
     }
     if(x.retry){end(x,"会话已结束或授权不可用。可手动开启新会话。");return}
     continue;
    }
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
   modal("文件传输",browse,stack("entry",make("b","","发送给 "+title(r)),input,sendBtn),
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
 async function routeSettings(){
  const r=peer;if(!r)return;
  const ok=begin(r,"连接方式"),g=await send(r,"info");if(!ok())return;
  const [a,local]=field("本机的私网 IPv4","例如 192.168.1.10",g.localip||"");
  const [b,other]=field("这台配对设备的私网 IPv4","例如 192.168.1.20",g.remoteip||"");
  async function apply(label,resource){
   if(!ok())return;
   await send(r,"route",{label,resource});
   if(ok()){dialog.close();say(resource?"下次连接将优先尝试私网直连":"已恢复仅使用中继")}
  }
  modal("连接方式",make("b","",title(r)),par("默认使用加密中继。在两台设备上互填私网地址并保存，即可优先直连。请只填写自己管理的设备地址。"),a,b,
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
   modal("对方共享",make("b","",title(r)+" · "+(v.route==="direct"?"私网直连":"加密中继")),par(v.files.length?"显示专属共享目录前 256 项中可下载的普通文件。":"共享目录内暂无可下载文件。"),query,body,button("返回文件",files));
  }catch(e){if(ok())modal("无法浏览共享",par(reason(e)),button("返回文件",files))}
 }
 async function permissions(){
  const r=peer;if(!r)return;
  const ok=begin(r,"访问授权");
  try{
   const g=await send(r,"info");if(!ok())return;
   const scopes={files:"接收文件",share:"读取专属共享目录",clip:"接收剪贴板文本",terminal:"远程终端"};
   const blocks=[make("h3","",title(r)+" → 本机"),par("只设置对方能在本机做什么。更改授权会断开当前访问。")];
   if(g.enabled){
    blocks.push(make("b","",scope19(g.scope)+"　·　"+(g.active?"使用中":g.ready?"等待连接":"正在连接中继")),par("有效至 "+fmt(g.until)),
     button("立即撤销并断开",async()=>{await send(r,"revoke",{id:g.id});if(ok())await permissions()},"danger"));
   }else blocks.push(par("当前未授权，配对后仍可收发消息。"));
   blocks.push(button(g.localip?"连接方式 · 优先直连":"连接方式 · 加密中继",routeSettings));
   if(!g.fresh){modal("访问授权",...blocks,par("等待通讯录同步后再授权。"),button("刷新",permissions));return}
   const [b,minutes]=select("有效期",{"15":"15 分钟","1440":"1 天","129600":"90 天","525600":"365 天"});
   const detail=make("div","sshSetup"),controls=make("div","scope19");
   const selected=()=>Array.from(controls.querySelectorAll("input:checked"),x=>x.value);
   function update(){
    const keys=selected();detail.replaceChildren();
    if(keys.includes("files"))detail.append(par("对方可投递文件到 "+g.inbox+"。"));
    if(keys.includes("share"))detail.append(par("仅共享你放入此设备专属目录的普通文件。"+(g.share?"":"授权后显示目录。")));
    if(keys.includes("clip"))detail.append(par("文本只进入待复制区，5 分钟后清除。"));
    if(keys.includes("terminal")){
     const copy=button("复制专用公钥",async()=>{await navigator.clipboard.writeText(g.public_line);copy.textContent="公钥已复制"});
     detail.append(par("首次使用请确认本机 OpenSSH 已开启，将以下公钥作为单独一行加入当前用户的 ~/.ssh/authorized_keys。"),make("code","",g.public_line),copy,par("本机 SSH 指纹"),make("code","",g.pin));
    }
   }
   for(const [key,text] of Object.entries(scopes)){
    if(key==="terminal"&&!g.account)continue;
    const label=make("label"),x=make("input");
    x.type="checkbox";x.value=key;x.checked=!!g.enabled&&(g.scope==="both"?"files+terminal":g.scope).split("+").includes(key);
    x.onchange=update;label.append(x,text);controls.append(label);
   }
   update();
   const apply=button(g.enabled?"更改授权":"设置授权",()=>{
    const keys=selected();if(!keys.length){alertAt($("error"),"请至少选择一项权限。");return}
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
