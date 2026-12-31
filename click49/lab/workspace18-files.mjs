// Temporary test profiles only. All paths are fixed locally. No received file is executed.
import {spawnSync} from "node:child_process";
import {randomBytes,createHash} from "node:crypto";
import {writeFileSync,readFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";

const side=process.env.SIDE;
assert(["windows","ubuntu"].includes(side));
const win=side==="windows";
const sha=b=>createHash("sha256").update(b).digest("hex");
const run=(args,input,deny=false)=>{
  const r=spawnSync(process.execPath,["resident.mjs",...args],{
    env:{...process.env,LINK_HOME:resolve("profile"),NODE_NO_WARNINGS:"1"},
    encoding:"utf8",timeout:120000,input,stdio:["pipe","pipe","pipe"]});
  const code=r.stderr?.trim().split(/\s+/).at(-1);
  if(deny){
    assert(r.status===1&&["no_link","missing","forbidden","denied","unavailable","not_found","file_expired"].includes(code),"expected denial: "+(/^[a-z_]+$/.test(code)?code:"unexpected"));
    return;
  }
  if(r.status!==0)throw Error(args[0]+" failed: "+(/^[a-z_]+$/.test(code)?code:"unexpected"));
  return JSON.parse(r.stdout);
};
if(process.argv[2]==="init"){
  const {user,pin}=run(["init","lab"+randomBytes(5).toString("hex"),"Transfer "+side,"host","lab18"]);
  writeFileSync("card.json",JSON.stringify({user,pin}),{flag:"wx"});
  process.exit(0);
}
assert.equal(process.argv[2],"exchange");
const peer=JSON.parse(readFileSync("peer/card.json"));
assert(/^lab[a-f0-9]{10}$/.test(peer.user)&&/^[a-f0-9]{24}$/.test(peer.pin));
assert.equal(run(["lookup",peer.user]).pin,peer.pin);
async function until(label,fn){
  for(let i=0;i<55;i++){
    const item=fn();
    if(item)return item;
    await sleep(3000);
  }
  throw Error("timeout: "+label);
}
const edge=state=>run(["sync"]).find(e=>e.peer===peer.user&&e.pin===peer.pin&&e.kind==="friend"&&e.out===win&&e.state===state&&e.days===1);
if(win)run(["request",peer.user,"1",peer.pin]);
else run(["accept",(await until("friend",()=>edge("pending"))).link]);
const {link}=await until("active",()=>edge("active"));
console.log("LINK18 verified peer and file consent",side);
const ready=name=>until(name,()=>run(["files",name]).find(m=>m.name===name&&!m.out&&m.link===link&&m.state==="ready"));
const receipt=id=>until("signed receipt",()=>run(["files",id]).find(m=>m.id===id&&m.link===link&&m.out&&m.savedAt));
const size=2*1048576+12345;
try{
  if(win){
    const data=randomBytes(size),digest=sha(data);
    writeFileSync("packet.bin",data,{flag:"wx"});
    const a=run(["sendfile",link,"packet.bin","1"]);
    assert.equal(a.done,1);
    const b=run(["sendfile",link,"packet.bin"]);
    assert.equal(b.id,a.id);assert.equal(b.skipped,1);assert.equal(b.done,3);
    console.log("LINK18 upload resumed 1+2",size,digest);
    await receipt(a.id);
    const back=await ready("proof.txt");
    const before=run(["checkfile",back.id]);
    assert.equal(before.size,64);
    assert.equal(run(["save",back.id,"return.txt"]).receipt,"accepted");
    assert.equal(readFileSync("return.txt","utf8"),digest);
    console.log("LINK18 signed receipt verified, encrypted return matched and acknowledged");
    await until("revoke",()=>!edge("active"));
    console.log("LINK18 revocation synchronized");
  }else{
    const {id}=await ready("packet.bin");
    const a=run(["save",id,"copy.bin","1"]);
    assert.equal(a.state,"paused");assert.equal(a.received,1);assert(!existsSync("copy.bin"));
    const b=run(["save",id,"copy.bin"]);
    assert.equal(b.skipped,1);assert.equal(b.fetched,2);assert.equal(b.receipt,"accepted");
    const data=readFileSync("copy.bin"),digest=sha(data);
    assert.equal(data.length,size);assert.equal(digest,b.sha);
    console.log("LINK18 download resumed 1+2",size,digest);
    const back=run(["attach",link,"proof.txt"],Buffer.from(digest));
    await receipt(back.id);
    console.log("LINK18 return signed receipt verified");
    run(["revoke",link]);
    assert(!edge("active"));
    assert(!run(["files",id]).some(m=>m.state==="ready"));
    run(["save",id,"denied.bin"],undefined,true);
    assert(!existsSync("denied.bin"));
    console.log("LINK18 post-revocation download denied, no target created");
  }
}finally{
  if(edge("active"))run(["revoke",link]);
}
