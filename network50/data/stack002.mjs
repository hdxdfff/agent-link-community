// Standalone verifier for the *published* short IPvX STACK-002 fixture.
// Strict source pins. No network, interface, writer, signer, model or child process.
// This independent pass consumes the expected public stream in order.
// The Python review also checks setup signatures and hypothetical visibility.
import {openSync,fstatSync,closeSync,constants,readSync,lstatSync} from 'node:fs'
import {createHash,createPublicKey,verify} from 'node:crypto'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'

const pins=new Map([
 ['signed-small.json','047e2cd205578e5e1d0fb34b1d8f6e6937ff5934ee713e2a9a1f718306d7d349'],
 ['signed-small.pcap','66aee22345a81b6408d0e22d8d15290bd9910c1aab089773e7d95ad516bb9df4']
])
function requireEvidence(condition){if(!condition)throw Error('Unverified public evidence')}
const joinBytes=(...parts)=>Buffer.concat(parts)
const byte=n=>Buffer.of(n)
const hex=s=>Buffer.from(s,'hex')
function sha(...parts){
 const h=createHash('sha256')
 for(const part of parts)h.update(part)
 return h.digest()
}
function nat(n,width=32){
 const b=Buffer.alloc(width)
 if(width===2)b.writeUInt16BE(n)
 else b.writeBigUInt64BE(BigInt(n),width-8)
 return b
}

function original(path,name){
 const loc=join(path,name),st=lstatSync(loc)
 requireEvidence(st.isFile()&&st.size>0&&st.size<320000)
 const f=openSync(loc,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
 try{
  const meta=fstatSync(f)
  requireEvidence(meta.isFile()&&meta.dev===st.dev&&meta.ino===st.ino&&meta.size===st.size)
  const b=Buffer.alloc(meta.size+1)
  let n=0,got
  while(n<b.length&&(got=readSync(f,b,n,b.length-n,null)))n+=got
  const bytes=b.subarray(0,n)
  requireEvidence(n===meta.size&&sha(bytes).toString('hex')===pins.get(name))
  return bytes
 }finally{closeSync(f)}
}

function endpointEvidence(report){
 const keys=[null,...report.test_trust.initial.registry.registrations.map(([k])=>
  createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:hex(k).toString('base64url')},format:'jwk'}))]
 const sample=Buffer.from(Array.from({length:8193},(_,n)=>n%251))
 const digest=sha(sample),s=report.endpoint_statements
 requireEvidence(report.source_nft===2&&report.destination_nft===1&&report.bytes===sample.length)
 requireEvidence(report.source_sha256===report.destination_sha256&&report.source_sha256===digest.toString('hex'))
 const stream=hex(s.start.stream)
 for(const [statement,stage,label] of [[s.start,1,2],[s.result,2,1]]){
  requireEvidence(statement.nft===label&&statement.stream===s.start.stream)
  const claim=joinBytes(Buffer.from('IPvX STACK-002 endpoint evidence v1\0'),byte(stage),
   hex(report.initial_checkpoint),nat(label),stream,nat(sample.length,8),digest)
  requireEvidence(verify(null,claim,keys[label],hex(statement.signature)))
 }
 return {sample,digest,stream,keys}
}

function* readPublished(bytes,report){
 requireEvidence(bytes.length===308676&&bytes.readUInt32LE(0)===0xa1b2c3d4&&bytes.readUInt32LE(20)===1)
 let at=24,total=0,count=0
 const tally={},links=new Map()
 while(at<bytes.length){
  const size=bytes.readUInt32LE(at+8)
  requireEvidence(size===bytes.readUInt32LE(at+12)&&size>=58&&size<=1514)
  at+=16
  const frame=bytes.subarray(at,at+size)
  at+=size
  requireEvidence(frame.length===size&&frame.readUInt16BE(12)===0x88b5&&frame.readUInt16BE(22)===size-14)
  const bcp=frame.subarray(14)
  requireEvidence(bcp.subarray(0,6).equals(hex('424350300002'))&&bcp.subarray(12,44).equals(hex(report.profile)))
  const tag=bcp[6],from=frame[11],to=tag===1?[0,3,4,2,1][from]:frame[5]
  tally[tag]=(tally[tag]??0)+1
  const edge='ix'+from+to
  const link=links.get(edge)??[0,0]
  link[0]++
  link[1]+=size
  links.set(edge,link)
  total+=size
  count++
  yield {tag,from,to,bcp}
 }
 requireEvidence(at===bytes.length&&total===report.ethernet_octets&&count===report.full_frames)
 requireEvidence(isDeepStrictEqual(tally,report.c99_kinds)&&links.size===8)
 for(const [edge,deltas] of Object.entries(report.link_deltas)){
  requireEvidence(isDeepStrictEqual(deltas.slice(0,2),links.get(edge)))
  requireEvidence(isDeepStrictEqual(deltas.slice(2,4),links.get('ix'+edge[3]+edge[2])))
 }
}

export function reviewPublic(directory){
 const path=resolve(directory)
 requireEvidence(lstatSync(path).isDirectory())
 const bytes=original(path,'signed-small.pcap')
 const report=JSON.parse(original(path,'signed-small.json').toString('utf8'))
 requireEvidence(pins.get('signed-small.pcap')===report.pcap_sha256)
 const {sample,digest,stream,keys}=endpointEvidence(report)
 const rows=readPublished(bytes,report),ids=new Set()
 let dataPackets=0,receipts=0,packetChecks=0,receiptFrames=0
 const claims=[]
 const anchor=hex(report.initial_checkpoint)
 const message=b=>sha('IPvX/STREAM-001\0',b)
 // The ordered comparison counts the twenty setup records. Only the Python
 // reader authenticates their signatures. Do not add both result counts.
 for(let i=0;i<20;i++){
  const {tag}=rows.next().value
  requireEvidence(tag===(i<12?1+i%3:4))
 }
 function checkPacket(kind,relay,unit,piece){
  const marker=piece===0
  const a=kind===5?2:1,b=3-a
  const route=[a,relay,b]
  const mid=message(unit)
  let immutable,packet
  for(let leg=0;leg<(marker?1:2);leg++){
   const {tag,from,to,bcp}=rows.next().value
   const body=bcp.subarray(44),header=bcp.subarray(0,44)
   const tail=body.subarray(-208)
   const core=body.subarray(0,-208)
   requireEvidence(tag===kind&&from===route[leg]&&to===route[leg+1]&&tail[40]===leg)
   requireEvidence(tail.subarray(80,144).equals(joinBytes(nat(from),nat(to))))
   requireEvidence(core.subarray(8,40).equals(anchor)&&core.subarray(100,132).equals(nat(a)))
   requireEvidence(core.subarray(152,184).equals(nat(b))&&core[353]===kind-5&&core[354]===3)
   requireEvidence(core.subarray(360,456).equals(joinBytes(nat(a),nat(relay),nat(b))))
   requireEvidence(core.subarray(240,272).equals(mid)&&core.subarray(304,336).equals(sha(unit)))
   requireEvidence(tail.subarray(48,80).equals(sha(core)))
   requireEvidence(core.readUInt16BE(356)===core.length-664)
   requireEvidence(core.subarray(568,600).equals(sha(core.subarray(600,-64))))
   const sourceClaim=joinBytes(Buffer.from('IPvX-BCP/0.2/packet\0'),header,core.subarray(0,-64))
   const hopClaim=joinBytes(Buffer.from('IPvX-BCP/0.2/hop\0'),header,tail.subarray(0,-64))
   requireEvidence(verify(null,sourceClaim,keys[a],core.subarray(-64)))
   requireEvidence(verify(null,hopClaim,keys[from],tail.subarray(-64)))
   packetChecks++
   if(tag===6)receiptFrames++
   if(leg===0){
    immutable=core
    packet=core.subarray(272,304).toString('hex')
    requireEvidence(!ids.has(packet))
    ids.add(packet)
   }else requireEvidence(immutable.equals(core))
   // The independent Python reader derives these same fields from the observed
   // packet IDs and signed fields. Here they come from the expected sequence.
   claims.push([20+packetChecks,kind,leg,a,relay,piece,mid.toString('hex'),packet,
    sha(immutable).toString('hex')])
  }
  if(!marker){
   if(kind===5)dataPackets++
   else receipts++
  }
  return packet
 }
 for(let i=1;i<=65;i++){
  const offset=(i-1)*128
  const chunk=sample.subarray(offset,offset+128)
  const body=joinBytes(Buffer.from('IXT1'),Buffer.of(2,0),nat(chunk.length,2),stream,nat(offset,8),nat(sample.length,8),digest,chunk)
  const first=checkPacket(5,i<=36?3:4,body,i)
  if(i===36){
   const next=checkPacket(5,4,body,i)
   const {dropped_receipt:lost,alternate_retry:retry}=report
   requireEvidence(first===lost.packet&&next===retry.packet&&first!==next)
   requireEvidence(lost.at_chunk===i&&lost.message===retry.message&&lost.message===message(body).toString('hex'))
  }
  checkPacket(6,i<36?3:4,body,i)
 }
 checkPacket(5,4,Buffer.from('revocation check'),0)
 requireEvidence(rows.next().done&&receipts===report.completed_receipts&&ids.size===132)
 requireEvidence(claims.length===263)
 return {input:'STACK-002/signed-small',testEndpointSignatures:2,
  orderedObservationsSha256:sha(JSON.stringify(claims)).toString('hex'),
  counts:{frames:report.full_frames,bytes:report.ethernet_octets,setupAndRouteFrames:20,
   dataPacketsBothLegs:dataPackets,receiptPacketsBothLegs:receipts,receiptFrames,
   sourceChecksIncludingForwardedCopies:packetChecks,hopChecks:packetChecks,distinctPackets:ids.size,
   finalProbeObservedLegs:1,retryPiece:36},
  controlSignaturesChecked:false,applicationReceiptsVerified:false,registryConsensusVerified:false,
  livePathVerified:false,independentOperationVerified:false,decryptionPerformed:false}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  requireEvidence(process.argv.length===3)
  console.log(JSON.stringify(reviewPublic(process.argv[2]),null,2))
 }catch{
  console.error('No verified result. Supply a local folder with the two original signed-small files from STACK-002.')
  process.exitCode=1
 }
}
