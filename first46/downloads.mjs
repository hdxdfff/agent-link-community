// Only public, immutable release ZIPs. See RFC 9110 sections 13.1.5 and 14.
// Normal downloads stay streamed. A single range can read only a bounded asset.
const path=/^\/sdk\/AgentLink-[a-zA-Z0-9-]{1,72}-[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\.zip$/
const max=2*1024*1024

function single(header){
 if(!header||header.length>128)return null
 const m=/^bytes=([0-9]*)-([0-9]*)$/i.exec(header)
 if(!m||!(m[1]||m[2]))return null
 // Parse bounded decimal strings before converting offsets to JS numbers.
 const from=m[1]?BigInt(m[1]):null,to=m[2]?BigInt(m[2]):null
 if(from!==null&&to!==null&&from>to)return null
 return {from,to}
}

function span({from,to},size){
 const n=BigInt(size)
 if(n===0n)return null
 if(from===null){
  if(to===0n)return null
  return [Number(to>=n?0n:n-to),size-1]
 }
 if(from>=n)return null
 return [Number(from),to===null||to>=n?size-1:Number(to)]
}

function matching(req,h){
 if(!req.headers.has('if-range'))return true
 const tag=h.get('etag')
 return tag!==null&&/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(tag)&&req.headers.get('if-range')===tag
}

async function readBounded(body,expected){
 const reader=body.getReader()
 const chunks=[]
 let size=0
 try{
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.byteLength
   if(size>max){
    await reader.cancel()
    return null
   }
   chunks.push(value)
  }
  if(expected!==null&&Number(expected)!==size)return null
  const data=new Uint8Array(size)
  let offset=0
  for(const part of chunks){data.set(part,offset);offset+=part.byteLength}
  return data
 }finally{reader.releaseLock()}
}

export async function download(req,pathname,assets){
 if(!path.test(pathname))return assets.fetch(req)
 const get=req.method==='GET'
 const wanted=get?single(req.headers.get('range')):null
 let source=req
 if(req.headers.has('range')||req.headers.has('if-range')){
  const fields=new Headers(req.headers)
  fields.delete('range')
  fields.delete('if-range')
  source=new Request(req,{headers:fields})
 }
 const full=await assets.fetch(source)
 const h=new Headers(full.headers)
 if(full.status!==200||h.get('content-type')?.split(';')[0].trim()!=='application/zip'||
    h.has('content-range')||h.has('content-encoding')&&h.get('content-encoding')!=='identity'||
    Number(h.get('content-length'))>max)return full
 h.set('accept-ranges','bytes')
 if(!wanted||!matching(req,h)||!full.body)return new Response(full.body,{headers:h})
 // The binding contains release files only. Refuse truncated/inconsistent assets
 // before emitting a Content-Range, even if the requested prefix was available.
 const data=await readBounded(full.body,h.get('content-length'))
 if(!data)
  return new Response(null,{status:502,headers:{'cache-control':'no-store'}})
 const part=span(wanted,data.length)
 for(const key of ['content-length','content-md5','content-digest','digest','transfer-encoding'])h.delete(key)
 h.set('cache-control','no-store')
 if(!part){
  h.set('content-range','bytes */'+data.length)
  for(const key of ['content-type','content-disposition'])h.delete(key)
  return new Response(null,{status:416,headers:h})
 }
 const [start,end]=part
 h.set('content-range','bytes '+start+'-'+end+'/'+data.length)
 h.set('content-length',String(end-start+1))
 return new Response(data.subarray(start,end+1),{status:206,headers:h})
}
