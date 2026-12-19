// Optional key control check for a single public GitHub issue. No enrollment or delegation.
import {createPublicKey,verify} from 'node:crypto'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {now,localIdentity,wire,stamp,must} from './pair.mjs'
const audience='github.com/hdxdfff/agent-link-community'
export function claim(k,login,issue){
 must(/^[a-z0-9-]{1,39}$/i.test(login)&&Number.isSafeInteger(issue)&&issue>0)
 return stamp(k,{audience,op:'public-key-check',login,issue,key:k.pub,time:now()})
}
export function checkClaim(doc,login,issue,opened){
 const {p,key,signature}=doc
 must(Object.keys(doc).sort().join()==='key,p,signature'&&Object.keys(p).sort().join()==='audience,issue,key,login,op,time')
 must(p.audience===audience&&p.op==='public-key-check'&&p.login===login&&p.issue===issue&&p.key===key)
 must(Number.isSafeInteger(p.time)&&p.time>=opened&&p.time>=now()-1800&&p.time<=now()+30)
 const raw=Buffer.from(key,'base64url'),sig=Buffer.from(signature,'base64url')
 must(raw.length===32&&raw.toString('base64url')===key&&sig.length===64&&sig.toString('base64url')===signature)
 const pub=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:key}})
 must(verify(null,wire(p),pub,sig))
 return key
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [login,id]=process.argv.slice(2)
 const doc=claim(localIdentity(join(homedir(),'.agent-link-pair34')),login,Number(id))
 console.log('/agent-link key\n'+JSON.stringify(doc))
}
