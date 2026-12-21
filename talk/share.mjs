// A closed service has two views. Derive the expected peer and all three
// anchors exclusively from the original local side, before opening any parcel.
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {createPrivateKey,createPublicKey} from 'node:crypto'
import {address,check,exact,hash,must,now,raw,stamp} from '../mesh/wire.mjs'
import {meetWire} from '../messenger/intro-wire.mjs'
import {inspectConversation} from './archive.mjs'
import {parseProofFile,verifyContactConversation,verifyRevocation} from './closed.mjs'

const json=JSON.stringify
const trust=pins=>({link:{key:pins.link.key},summit:{key:pins.summit.key}})
const prefix='AgentLink/ProofShare/1'
function original({introduction,conversation,withdrawal}){
 return [parseProofFile(introduction,7600),parseProofFile(conversation,76000),parseProofFile(withdrawal,3000)]
}

async function side(documents,pins){
 const [m,t,w]=documents,records=documents.map(v=>json(v))
 const wire=meetWire(pins)
 const meeting=await wire.offline(records[0])
 const cut=verifyRevocation(records[2],{pins})
 const {offer,join}=meeting.body
 const audit=await inspectConversation([records[1]],{pins})
 must(audit.kind==='conversation'||audit.kind==='requester')
 const owner=audit.kind==='conversation'
 const role=owner?'owner':'requester'
 const me=owner?audit.owner:audit.requester,peer=owner?audit.requester:audit.owner
 const {session,approved}=audit
 must((owner?audit.confirmed:audit.checked)===approved)
 const revisions=owner?audit.turns.map(t=>t.other):audit.reviews.map(l=>l.rev)
 const last=owner?Math.max(t.end.p.at,...audit.turns.map(t=>t.confirmedAt)):
  Math.max(...t.pairs.map(i=>i.review.receipt.p.at))
 const subjects=[offer.p.src,join.p.src]
 must(me!==peer&&subjects.includes(me)&&subjects.includes(peer)&&m.query.p.src===me)
 must(w.query.p.src===me&&w.query.p.dst===peer)
 must(meeting.at<=(owner?t.plan:t.authorization).p.at&&cut.observedAt>=last)
 must(revisions.length&&revisions.every(v=>v===cut.revision))
 const final=owner?audit.code:hash(json(['AgentLink/Talk/5.0','receipt',session,...audit.reviews.map(l=>l.readCode)]))
 const anchors=[await wire.code('host',offer,join),await wire.code('guest',offer,join),final]
 const pair=hash(json([prefix+'/pair',session,...anchors]))
 const commitment=hash(json([prefix+'/content',...records.map(v=>hash(v))]))
 const approval=hash(json([prefix+'/consent',me,peer,role,pair,commitment]))
 const review=Object.freeze({role,introductionRole:meeting.role,localFingerprint:cut.addressFingerprint,
  peerFingerprint:cut.peerFingerprint,session,turns:approved,withdrawnRevision:cut.revision,
  observedAt:cut.observedAt,pair,approval})
 return {me,peer,records,anchors,review,commitment}
}

export async function reviewShare(files,{pins}){
 return (await side(original(files),trust(pins))).review
}


const format='agentlink.proof-share.1',block=90112
const fields='at src dst role pair session content ephemeral nonce'
export const maxShareBytes=121000
const b64=b=>Buffer.from(b).toString('base64url')

function identity(me){
 const {address:src,box,signing:{key,secret}}=me
 const parts=address(src),local={address:src,box,signing:{key,secret}}
 const x=raw(box)
 try{
  must(b64(nacl.box.keyPair.fromSecretKey(x).publicKey)===parts[3]&&key===parts[2])
  const privateKey=createPrivateKey({key:Buffer.from(secret,'base64url'),format:'der',type:'pkcs8'})
  must(privateKey.asymmetricKeyType==='ed25519'&&createPublicKey(privateKey).export({format:'jwk'}).x===key)
  return local
 }finally{x.fill(0)}
}
function agreed(who,local,peer){
 must(who.address===local.me&&peer===local.review.peerFingerprint)
}
// Reject invalid peers consistently with the Python libsodium binding.
function boxKey(publicKey,secretKey){
 const result=nacl.scalarMult(secretKey,publicKey)
 try{must(!nacl.verify(result,new Uint8Array(32)))}finally{result.fill(0)}
 return publicKey
}

export async function sealShare(me,files,{pins,expectedPeerFingerprint,approve}){
 try{
  const who=identity(me)
  const docs=original(files)
  const local=await side(docs,trust(pins))
  agreed(who,local,expectedPeerFingerprint)
  const {role,pair,session,approval,observedAt}=local.review
  const at=now()
  must(approval===approve&&at>=observedAt)
  const {publicKey,secretKey}=nacl.box.keyPair()
  const bytes=nacl.randomBytes(nacl.box.nonceLength)
  const ephemeral=b64(publicKey),nonce=b64(bytes)
  const clear=Buffer.alloc(block,32)
  try{
   const peer=boxKey(raw(address(local.peer)[3]),secretKey)
   const authorization=stamp(who.signing,'proof.share',{at,src:local.me,dst:local.peer,
    role,pair,session,content:local.commitment,ephemeral,nonce})
   const [introduction,conversation,withdrawal]=docs
   const payload=json({authorization,introduction,conversation,withdrawal})
   must(Buffer.byteLength(payload)<=block)
   clear.write(payload)
   return Buffer.from(json({format,ephemeral,nonce,body:b64(nacl.box(clear,bytes,peer,secretKey))}))
  }finally{secretKey.fill(0);clear.fill(0)}
 }catch{throw Error('Could not approve this disclosure')}
}

function openParcel(who,outer){
 exact(outer,'format ephemeral nonce body')
 const {body,nonce,ephemeral}=outer
 must(outer.format===format&&typeof body==='string'&&body.length===Math.ceil((block+16)*4/3))
 const bytes=Buffer.from(body,'base64url'),secret=raw(who.box)
 must(bytes.length===block+16&&b64(bytes)===body)
 let clear
 try{
  clear=nacl.box.open(bytes,raw(nonce,24),boxKey(raw(ephemeral),secret),secret)
  must(clear&&clear.length===block)
  let end=block
  while(end&&clear[end-1]===32)end--
  const content=Buffer.from(clear.buffer,clear.byteOffset,end)
  const doc=parseProofFile(content,block)
  exact(doc,'authorization introduction conversation withdrawal')
  must(content.equals(Buffer.from(json(doc))))
  return doc
 }finally{secret.fill(0);if(clear)clear.fill(0)}
}

export async function matchShare(me,files,envelope,{pins,expectedPeerFingerprint}){
 try{
  const who=identity(me),roots=trust(pins)
  const outer=parseProofFile(envelope,maxShareBytes)
  const local=await side(original(files),roots)
  agreed(who,local,expectedPeerFingerprint)
  const {role,pair,session,turns}=local.review
  const incoming=openParcel(who,outer)
  const p=check(incoming.authorization,address(local.peer)[2],'proof.share',fields)
  must(Number.isSafeInteger(p.at)&&p.at<=now()+60&&p.src===local.peer&&p.dst===local.me&&
   p.ephemeral===outer.ephemeral&&p.nonce===outer.nonce&&p.pair===pair&&p.session===session&&p.role!==role)
  const peer=await side([incoming.introduction,incoming.conversation,incoming.withdrawal],roots)
  must(peer.me===local.peer&&peer.peer===local.me&&peer.anchors.every((v,i)=>local.anchors[i]===v))
  must(peer.review.pair===pair&&peer.review.role===p.role&&p.content===peer.commitment&&p.at>=peer.review.observedAt)
  const [s,v]=role==='owner'?[local.records,peer.records]:[peer.records,local.records]
  const [hostCode,guestCode,conversationCode]=local.anchors
  const history=await verifyContactConversation({meetings:[s[0],v[0]],owner:s[1],requester:v[1],
   revocations:[s[2],v[2]]},{pins:roots,hostCode,guestCode,conversationCode})
  return Object.freeze({role,peerFingerprint:expectedPeerFingerprint,pair,session,turns,
   code:history.code,peerSharedAt:p.at,independentOperatorsVerified:false,modelVerified:false,
   currentGrantsChecked:false,grantsCreated:false})
 }catch{throw Error('Could not match this sealed history')}
}

export {identity as shareIdentity}
