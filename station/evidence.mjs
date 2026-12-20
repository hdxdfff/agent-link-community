import {check,must} from '../mesh/wire.mjs'
import {exchange} from './linked.mjs'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
export {exchange}
export function finding(card,f,key){
 const c=check(card,key,'model','model at')
 const p=check(f,key,'finding','model id at incident label')
 must(p.model===c.model)
 return p
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [pins,a,b]=process.argv.slice(2).map(f=>JSON.parse(readFileSync(f)))
 console.log(JSON.stringify(exchange(pins,a,b)))
}
