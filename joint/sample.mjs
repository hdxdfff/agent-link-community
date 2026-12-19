import {readFileSync} from 'node:fs'
import {audit,pairing} from './evidence.mjs'
import {must} from '../mesh/wire.mjs'
const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)))
const sample=read('./sample.json')
const pair=pairing(read('../messenger/pins.json'),...sample.publicTrialAddresses)
must(pair.trial==='5f8f05332011cb14aadaae34dc13cf3feede7f8b40a658e3943a96155301313c')
const result=audit(pair,sample.proof)
must(result.transcript==='d4bab8c141845d473d1b0e604bc73b37897c91e87987d50ba4524a26e0ecf4d2')
console.log(JSON.stringify({offline:true,controlledBy:'one maintainer',...result},null,2))
