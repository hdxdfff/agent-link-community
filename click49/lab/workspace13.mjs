// Interoperability fixture: one short-lived resident. Only test profiles and synthetic bytes.
import {execFileSync} from "node:child_process";
import {setTimeout as wait} from "node:timers/promises";
import {randomBytes,createHash} from "node:crypto";
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
const run=(args,input)=>JSON.parse(execFileSync(process.execPath,["resident.mjs",...args],{input,encoding:"utf8",timeout:40000}));
const [a,b]=[process.env.LINK_FIRST,process.env.LINK_SECOND].map(x=>{
 const [user,pin]=x.split(":");assert(/^lab[a-z0-9]{10}$/.test(user)&&/^[a-f0-9]{24}$/.test(pin));
 return {user,pin};
});
assert.notEqual(a.user,b.user);
const u="lab"+randomBytes(5).toString("hex");
const me=run(["init",u,"Ubuntu 验收站","agent","lab13"]);
for(const x of [a,b])assert.equal(run(["lookup",x.user]).pin,x.pin);
writeFileSync("cloud.json",JSON.stringify(me),{flag:"wx"});
const end=Date.now()+450000;

const until=async fn=>{
 while(Date.now()<end){const value=fn();if(value)return value;await wait(3500)}
 throw Error("expired");
};
let room;
try{
 await until(()=>{
   const list=run(["sync"]);
   const e=list.find(v=>v.peer===a.user&&v.kind==="friend"&&v.pin===a.pin&&v.days===1&&!v.out);
   if(e?.state==="pending"){run(["accept",e.link]);return true}
   return e?.state==="active";
 });
 room=await until(()=>run(["rooms"]).find(r=>r.state==="pending"&&r.name==="Lab13"&&r.owner===a.user));
 assert.deepEqual(room.members.map(m=>m.user).sort(),[me.user,a.user,...(room.members.length===3?[b.user]:[])].sort());
 run(["join",room.id]);
 await until(()=>run(["rooms"]).some(r=>r.id===room.id&&[a,b,me].every(x=>r.members.some(m=>m.user===x.user&&m.state==="active"))));
 console.log("Three signed members active");
 const messages=()=>{run(["sync"]);return run(["inbox"]).filter(m=>m.room===room.id&&!m.out)};
 const m=await until(()=>messages().find(m=>m.sender===a.user&&m.file==="probe.bin"&&m.size===32768));
 const {sha}=run(["checkfile",m.request]);
 console.log("Ubuntu decrypted SHA256",sha);
 run(["group",room.id],"ACK "+sha);
 const bytes=randomBytes(16384),digest=createHash("sha256").update(bytes).digest("hex");
 run(["attach",room.id,"ubuntu.bin"],bytes);
 console.log("Ubuntu sealed SHA256",digest);
 await until(()=>{const ms=messages();return ms.some(m=>m.sender===a.user&&m.text==="OK "+digest)&&ms.some(m=>m.sender===b.user&&m.text==="HOST "+digest)});
 console.log("Windows and local host both confirmed the random bytes");
}finally{
 if(room)run(["leave",room.id]);
 for(const e of run(["sync"]))if(e.state==="active")run(["revoke",e.link]);
}
