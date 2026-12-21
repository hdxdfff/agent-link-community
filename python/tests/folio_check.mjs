// Independent JS calculation for the all-local Python exercise. Only signed
// records and synthetic public pins enter here. No browser or vault is used.
import {readFileSync} from 'node:fs'
import {selection} from '../../delivery/pair/check.mjs'
import {matchArchives} from '../../delivery/pair/match.mjs'

const {first,second,code,pins}=JSON.parse(readFileSync(0,'utf8'))
const result=await matchArchives(first,second,pins,code)
const doc=JSON.parse(first),views=JSON.parse(doc.receipt.p.body).state
const reviews=[]
for(const h of ['link','summit']){
 const {src,dst}=views[h].p
 const r=await selection(doc[h],pins,src,dst)
 reviews.push({approval:r.preview,slot:r.slot,entries:r.files.length,selected:r.report.digest})
}
console.log(JSON.stringify({result,reviews}))
