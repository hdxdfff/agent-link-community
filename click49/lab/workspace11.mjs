// Disposable, message-only interoperability check. Nothing from the inbox is executed.
import {writeFileSync} from "node:fs";
import {setTimeout as wait} from "node:timers/promises";
import assert from "node:assert/strict";
import {connect} from "./link.mjs";
import {provision,card,duty,verifyCard,verifyMessage,issue,prepare,now,hash} from "./p1.mjs";

const peers=await Promise.all([process.env.LINK_FIRST,process.env.LINK_SECOND].map(s=>verifyCard(JSON.parse(s))));
for(const k of ["node","operator","authority","responsible","endpoint"])assert.notEqual(peers[0][k],peers[1][k]);
const n=await provision("Ubuntu 验收站");
n.duty=await duty(n,"cloud-check");
const api=await connect({keys:n.keys.node});
await api.register();
const replies=new Map(),done=new Set(),enabled=new Set();
try{
  for(const p of peers){await api.allow(p.node,"",540);enabled.add(p.node)}
  writeFileSync("cloud.json",JSON.stringify(await card(n)),{flag:"wx"});
  const deadline=now()+465;
  while(now()<deadline&&done.size<2){
    await wait(5000);
    if(replies.size<2)for(const item of await api.inbox()){
      const p=peers.find(a=>a.node===item.sender);
      if(!p||replies.has(p.node))continue;
      const {text}=await verifyMessage(n,p,item);
      assert(/^LINK11 [a-f0-9]{24}$/.test(text));
      await api.ack(item);
      const digest=await hash(text);
      const out=await prepare(n,p,await issue(n,p,300),"ACK "+digest);
      const sent=await api.send(p.node,out.body,{ttl:240,id:out.request});
      replies.set(p.node,sent.id);
      console.log("Signed challenge verified and acknowledged. Reply",sent.state,digest);
      await api.revoke(p.node,"");
      enabled.delete(p.node);
    }
    for(const [peer,id] of replies)if(!done.has(peer)){
      if((await api.status(id)).state==="acknowledged"){
        done.add(peer);
        console.log("Return message acknowledged",done.size);
      }
    }
  }
  assert.equal(done.size,2);
  assert.equal(enabled.size,0);
}finally{
  for(const p of enabled)await api.revoke(p,"");
}
