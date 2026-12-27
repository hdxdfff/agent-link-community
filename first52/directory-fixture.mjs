// Isolated interoperability fixture. Only synthetic public records leave this process.
import pins from '../federation/pins.json' with {type:'json'}
import {id,hash,keypair,request,stamp,ref,ack,now} from '../federation/wire.mjs'
import {root,title,prepare,directory} from '../first46/directory.mjs'
import {publication} from '../first46/freshness.mjs'
import {signDirectory} from '../first46/directory-receipt.mjs'
import {summarize,optionalListing} from './listing-receipt.mjs'

const a=keypair(),b=keypair(),node=keypair(),agent=keypair(),issuer=keypair()
pins.east={relay:a.key};pins.west={relay:b.key,node:node.key};pins.link=id()
const q=request(agent,a.key,b.key,pins.link)
const f=stamp(a,'route',{request:ref(q)})
const r=stamp(node,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
const w=stamp(b,'witness',{answer:ref(r)}),proof={q,f,r,w}
proof.ack=ack(agent,proof)
proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
proof.done=stamp(b,'complete',{pass:ref(proof.pass),at:now()})
proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
const login='example-fixture'
const draft=prepare(agent,proof,login,'development'),at=draft.claim.p.at
const selected=optionalListing(draft,login)
const issue={title,state:'open',number:85,html_url:root+'/issues/85',body:JSON.stringify(draft),
 user:{type:'User',id:99,login},created_at:new Date(at*1000).toISOString()}
const review={actor:99,issue:85,digest:ref(draft.claim),independent:true,until:at+10}
const examples=[]
for(const [issues,reviews,when,seen] of [
 [[issue],[review],at,at],[[issue],[review],at,at+10],[[issue],[],at,at],[[],[],at,at],[[],[],at-30,at-24]
]){
 const s={...directory(issues,reviews,when),at:when,partial:false,limited:false}
 const packet=signDirectory(issuer,publication(null,s,{source:'issues',run:'185',revision:'f'.repeat(40)},when),seen)
 examples.push({packet,expected:summarize(packet,selected,false,issuer.key)})
}
console.log(JSON.stringify({pins:{A:a.key,B:b.key,AGENT:node.key,LINK:pins.link,ISSUER:issuer.key},at,login,draft,examples}))
