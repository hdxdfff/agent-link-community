// Manual, disposable, text-only interoperability test. The two permitted
// callers, their signing roles and their test services are fixed before polling.
import {writeFileSync} from "node:fs";
import {generateKeyPairSync,createPublicKey,sign,verify,createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {connect} from "./link.mjs";
import {encode} from "./agent-link.mjs";
import assert from "node:assert/strict";
const bytes=(label,body)=>Buffer.from("Link/P1/"+label+"\0"+encode(body));
const pair=()=>generateKeyPairSync("ed25519");
const pub=k=>k.publicKey.export({format:"jwk"}).x;
const proof=(k,l,v)=>sign(null,bytes(l,v),k.privateKey).toString("base64url");
function check(x,l,v,s){
  const key=createPublicKey({key:{kty:"OKP",crv:"Ed25519",x},format:"jwk"});
  assert(verify(null,bytes(l,v),key,Buffer.from(s,"base64url")));
}
const now=()=>Math.floor(Date.now()/1000);
const peers=[process.env.LINK_FIRST,process.env.LINK_SECOND].map((value,index)=>{
  const [node,operator,authority,responsible,...extra]=value.split(",");
  assert(!extra.length&&/^agentbridge:\/\/[a-f0-9]{32}\/agt_[a-f0-9]{32}$/.test(node));
  for(const field of [operator,authority,responsible])assert(/^[a-zA-Z0-9_-]{43}$/.test(field));
  assert.equal(new Set([operator,authority,responsible]).size,3);
  return {node,operator,authority,responsible,service:index?"team-report":"team-probe"};
});
assert.notEqual(peers[0].node,peers[1].node);
assert.notEqual(peers[0].operator,peers[1].operator);
const bot=await connect(),op=pair(),admin=pair(),custodian=pair();
const self={node:bot.address,operator:pub(op),authority:pub(admin),responsible:pub(custodian)};
await bot.register();
const completed=new Set();
try{
  for(const p of peers)await bot.allow(p.node,p.service,540);
  writeFileSync("cloud.json",JSON.stringify(self),{flag:"wx"});
  const deadline=now()+480;
  while(now()<deadline&&completed.size!==2){
    await sleep(4500);
    for(const item of await bot.inbox()){
      const p=peers.find(r=>r.node===item.sender);
      if(!p||completed.has(p.node)||item.packet.service!==p.service)continue;
      const {grant,authority_proof,action,operator_proof}=JSON.parse(item.packet.text);
      assert.deepEqual(grant,{...p,to:self.node,id:grant.id,expires:grant.expires,epoch:grant.epoch,limit:1});
      assert(/^[0-9a-f-]{36}$/.test(grant.id)&&Number.isSafeInteger(grant.epoch)&&grant.epoch>0);
      assert(Number.isSafeInteger(grant.expires)&&grant.expires>now()&&grant.expires<=now()+615);
      check(p.authority,"grant",grant,authority_proof);
      assert.deepEqual(action,{grant,authority_proof,request:item.id,nonce:action.nonce});
      assert(/^[0-9a-f]{32}$/.test(action.nonce));
      check(p.operator,"action",action,operator_proof);
      const digest=createHash("sha256").update(action.nonce).digest("hex");
      const reply={...self,request:item.id,to:p.node,service:p.service,grant:grant.id,digest};
      const consent=proof(admin,"receipt",reply);
      await bot.reply(item,encode({reply,consent,signature:proof(op,"result",{reply,consent})}));
      await bot.revoke(p.node,p.service);
      completed.add(p.node);
      console.log(p.service,"operator and issuer verified, replied, revoked",digest);
    }
  }
  assert.equal(completed.size,2);
}finally{
  for(const p of peers)if(!completed.has(p.node))await bot.revoke(p.node,p.service);
}
