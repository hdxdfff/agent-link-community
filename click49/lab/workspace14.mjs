// Interoperability fixture: one short-lived resident. Only test profiles and synthetic bytes.
import {execFileSync} from "node:child_process";
import {setTimeout as wait} from "node:timers/promises";
import {randomBytes,createHash} from "node:crypto";
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
const run=(args,input)=>JSON.parse(execFileSync(process.execPath,["resident.mjs",...args],{input,encoding:"utf8",timeout:990000,stdio:["pipe","pipe","pipe"]}));
const [a]=[process.env.LINK_FIRST].map(x=>{
 const [user,pin]=x.split(":");assert(/^lab[a-z0-9]{10}$/.test(user)&&/^[a-f0-9]{24}$/.test(pin));
 return {user,pin};
});

const u="lab"+randomBytes(5).toString("hex");
const me=run(["init",u,"Ubuntu 验收站","agent","lab14"]);
for(const x of [a])assert.equal(run(["lookup",x.user]).pin,x.pin);
writeFileSync("cloud.json",JSON.stringify(me),{flag:"wx"});
const end=Date.now()+2100000;

const until=async fn=>{
 while(Date.now()<end){const value=fn();if(value)return value;await wait(3500)}
 throw Error("expired");
};

let message;
try{
 await until(()=>{
   const list=run(["sync"]);
   const e=list.find(v=>v.peer===a.user&&v.kind==="friend"&&v.pin===a.pin&&v.days===1&&!v.out);
   if(e?.state==="pending"){run(["accept",e.link]);return true}
   return e?.state==="active";
 });

 const file=await until(()=>{
   run(["sync"]);
   return run(["inbox"]).find(m=>!m.out&&m.sender===a.user&&m.file==="synthetic.bin"&&m.size===1073741824);
 });
 message=file.request;
 let seen=0;
 await until(()=>{
   const {received}=run(["parts",file.request]);
   if(received!==seen)console.log("Stored parts",received);
   seen=received;return seen===1024;
 });
 const out=run(["checkfile",file.request]);
 assert.equal(out.size,1073741824);
 console.log("Ubuntu decrypted",out.size,"SHA256",out.sha,"root",out.root);
 run(["send",a.user],"ACK "+out.sha);
 await until(()=>{run(["sync"]);return run(["inbox"]).some(m=>!m.out&&m.text==="OK "+out.sha)});
 console.log("Verified signed return");
}finally{
 const edge=run(["sync"]).find(e=>e.state==="active"&&e.peer===a.user);
 if(edge)run(["revoke",edge.link]);
 assert(!run(["sync"]).some(e=>e.peer===a.user));
 if(message){
   try{run(["parts",message]);throw Error("unexpected permission")}
   catch(e){assert(String(e.stderr).includes("file_expired"))}
   console.log("Revoked access verified");
 }
}
