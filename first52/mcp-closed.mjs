// The caller selects four files at process start. The model never chooses paths,
// anchors, peers or trust roots. Do not send public addresses to the model.
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync} from 'node:fs'
import pins from '../messenger/pins.json' with {type:'json'}
import {must} from '../mesh/wire.mjs'
import {verifyClosedConversation} from '../talk/closed.mjs'

function file(path,limit,single=false){
 const a=lstatSync(path)
 must(a.isFile()&&(!single||a.nlink===1)&&a.size>0&&a.size<=limit)
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NONBLOCK??0)|(constants.O_NOFOLLOW??0))
 try{
  const b=fstatSync(fd)
  must(b.isFile()&&(!single||b.nlink===1)&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size)
  const buf=Buffer.alloc(b.size+1)
  let used=0,n
  while(used<buf.length&&(n=readSync(fd,buf,used,buf.length-used,null)))used+=n
  must(used===b.size)
  return buf.subarray(0,used)
 }finally{closeSync(fd)}
}

export async function closed(code,owner,requester,first,second){
 const result=await verifyClosedConversation({
  owner:file(owner,76000),requester:file(requester,32000),
  revocations:[file(first,3000),file(second,3000)]
 },{pins,conversationCode:code})
 return {check:()=>result}
}

export {file as readEvidence}
