// Pure operations are shared by the Worker, clients and offline verifier.
export const services=[
 {id:'latency',name:'延迟分布',sample:'142 97 183 136 89 105 98 940 201 136 121 118 154 173 113 206 231 124 155 129 166',description:'输入毫秒数，以空格或逗号分隔。'},
 {id:'unique',name:'清理重复行',sample:'east\nwest\neast\nrelay',description:'逐行去空白，保留首次出现的顺序，跳过空行。'},
 {id:'counts',name:'事件频次',sample:'delivered\nretry\ndelivered\nread',description:'每行一个事件，按出现次数从高到低汇总。'}
]
export function compute(service,text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>2048||!text.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))throw Error('input')
 if(service==='latency'){
  const tokens=text.trim().split(/[,，\s]+/)
  if(tokens.some(t=>!/^\d{1,8}(?:\.\d{1,3})?$/.test(t)))throw Error('numbers')
  const v=tokens.map(Number).sort((a,b)=>a-b),n=v.length
  return JSON.stringify({samples:n,medianMs:Math.round((v[(n-1)>>1]+v[n>>1])*5000)/10000,p95Ms:v[Math.ceil(n*.95)-1],maxMs:v.at(-1)})
 }
 const rows=text.split(/\r\n?|\n/).map(r=>r.trim()).filter(Boolean)
 if(service==='unique')return [...new Set(rows)].join('\n')
 if(service!=='counts')throw Error('service')
 const m=new Map()
 for(const r of rows)m.set(r,(m.get(r)||0)+1)
 return JSON.stringify([...m].sort((a,b)=>b[1]-a[1]))
}
