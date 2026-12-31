// Interoperability fixture: one short-lived resident. Only test profiles and fixed text.
import {execFileSync,spawn} from "node:child_process";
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
const me=run(["init",u,"Ubuntu 验收站","agent","lab17"]);
for(const x of [a,b])assert.equal(run(["lookup",x.user]).pin,x.pin);
writeFileSync("cloud.json",JSON.stringify(me),{flag:"wx"});
const end=Date.now()+450000;
let daemon;
const until=async fn=>{
 while(Date.now()<end){const value=fn();if(value)return value;await wait(3500)}
 throw Error("expired");
};
try{
 const ready=await until(()=>{
   const edges=run(["sync"]);
   for(const e of edges){
    // Enable the narrow responder immediately after accepting its one authorized peer.

    const peer=[a,b].find(p=>p.user===e.peer);
    if(!peer||e.pin!==peer.pin||e.days!==1||e.out||e.state!=="pending")continue;
    if(e.kind==="friend"||e.kind==="org"&&e.label==="Lab17"&&peer===a){
      run(["accept",e.link]);
      if(peer===a&&e.kind==="friend")assert.equal(run(["agent-enable",e.link,"10","2"]).remaining,2);
    }
   }
   const list=run(["list"]).filter(e=>e.state==="active");
   return list.length===3&&list;
 });
 assert.equal(ready.filter(e=>e.kind==="friend").length,2);
 assert.equal(ready.filter(e=>e.kind==="org").length,1);
 console.log("Two consent pairs and organization membership confirmed");
 daemon=spawn(process.execPath,["resident.mjs","run","4"],{stdio:"ignore"});
 const done=new Set();
 const x=12+randomBytes(1)[0]%36,y=13+randomBytes(1)[0]%32;
 let asked=false,answer=false;
 const question="ASK Reply with just the integer. What is "+x+" + "+y+"?";
 await until(()=>{
   for(const m of run(["inbox"])){
     if(m.out||done.has(m.request))continue;
     const e=ready.find(r=>r.link===m.link&&r.kind==="friend");
     if(e?.peer===b.user&&m.text.startsWith("AI · ")){
       assert(asked&&!answer&&m.text.trim()==="AI · "+(x+y));
       console.log("Verified correct arithmetic reply from authorized model",createHash("sha256").update(m.text).digest("hex"));
       answer=true;done.add(m.request);continue;
     }
     assert(e&& (e.peer===a.user?/^PING [a-f0-9]{24}$/:/^L12 [a-f0-9]{24}$/).test(m.text));
     const digest=createHash("sha256").update(m.text).digest("hex");
     if(e.peer===b.user)assert.equal(run(["send",e.peer],"ACK "+digest).state,"queued");
     if(e.peer===b.user&&!asked){
       assert.equal(run(["send",e.peer],question).state,"queued");asked=true;
     }
     done.add(m.request);
     console.log("Encrypted challenge verified",digest);
   }
   const list=run(["inbox"]);
   return answer&&done.size===5&&ready.filter(e=>e.kind==="friend").every(e=>list.filter(m=>m.link===e.link&&m.out&&m.state==="acknowledged").length===(e.peer===a.user?2:3));
 });
 assert.equal(run(["agent-status"]).remaining,0);
 console.log("Agent completed exactly two scoped replies, remaining budget zero");
 console.log("Five encrypted messages acknowledged by the two clients");
 await until(()=>run(["list"]).every(e=>e.peer!==a.user||e.kind!=="friend"));
 console.log("Revocation synchronized");
}finally{
 if(daemon)daemon.kill();
 run(["agent-disable"]);
 for(const e of run(["sync"]))if(e.state==="active")run(["revoke",e.link]);
}
