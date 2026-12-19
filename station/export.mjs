import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {root,local} from '../mesh/local.mjs'
import {verifyStatus} from '../mesh/sdk.mjs'
import {must,ref,hex,route} from '../mesh/wire.mjs'
const [id,file]=process.argv.slice(2)
must(hex(id)&&file)
const packet=JSON.parse(readFileSync(join(root,id+'.pending')))
const {m}=route(packet)
must(m.kind==='send'&&['request','result'].includes(m.type)&&m.id===id)
const status=await local().status(m.dst,id)
const checked=verifyStatus(status)
must(checked.state==='read'&&checked.tag===ref(packet))
writeFileSync(file,JSON.stringify({packet,status}),{flag:'wx',mode:0o600})
console.log('Saved signed ciphertext and metadata for',id)
