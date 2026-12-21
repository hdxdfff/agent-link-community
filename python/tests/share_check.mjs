// Disposable fixture identities arrive only through a private stdin pipe.
import {readFileSync} from 'node:fs'
import {createPrivateKey} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {address} from '../../mesh/wire.mjs'
import {matchShare,reviewShare,sealShare} from '../../talk/share.mjs'

try{
 const {pins,records,parcel,recipient,box,seed,expected,code}=JSON.parse(readFileSync(0))
 const key=address(recipient)[2]
 const privateKey=createPrivateKey({key:{kty:'OKP',crv:'Ed25519',x:key,d:seed},format:'jwk'})
 const secret=privateKey.export({type:'pkcs8',format:'der'}).toString('base64url')
 const me={address:recipient,box,signing:{key,secret}}
 const [introduction,conversation,withdrawal]=records.map(r=>Buffer.from(r))
 const files={introduction,conversation,withdrawal}
 const review=await reviewShare(files,{pins})
 for(const [k,v] of Object.entries(review))assert.equal(v,expected[k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())])
 const auth={pins,expectedPeerFingerprint:review.peerFingerprint,approve:review.approval}
 const prior=await matchShare(me,files,parcel,auth)
 assert.equal(prior.code,code)
 assert(!(prior.grantsCreated||prior.currentGrantsChecked||prior.modelVerified||prior.independentOperatorsVerified))
 const out=await sealShare(me,files,auth)
 assert.equal(out.length,parcel.length)
 const a=JSON.parse(parcel),b=JSON.parse(out)
 await assert.rejects(sealShare(me,files,{...auth,approve:'0'.repeat(64)}))
 await assert.rejects(sealShare(me,files,{...auth,expectedPeerFingerprint:review.localFingerprint}))
 await assert.rejects(matchShare({...me,box:seed},files,parcel,auth))
 await assert.rejects(matchShare(me,files,parcel,{...auth,expectedPeerFingerprint:review.localFingerprint}))
 for(const item of [out,parcel.slice(1),'','{}',Buffer.alloc(121001),
  parcel.replace('{"format":','{"format":"","format":'),JSON.stringify({...a,extra:true}),
  ...['nonce','ephemeral','body'].map(k=>JSON.stringify({...a,[k]:b[k]}))]){
  await assert.rejects(matchShare(me,files,item,auth))
 }
 const mutable=Buffer.from(parcel)
 const read=matchShare(me,files,mutable,auth)
 mutable.fill(0)
 conversation.fill(0)
 auth.pins.link.key=''
 assert.deepEqual(await read,prior)
 process.stdout.write(out)
}catch{
 console.error('The isolated cross-language fixture did not pass')
 process.exitCode=1
}
