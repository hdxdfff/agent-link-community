import {readFileSync} from 'node:fs'
import {inspect} from './protocol.mjs'
import {must} from '../mesh/wire.mjs'
const key='rhqaLZB9TJYm_Mqa5hcbReWYZ8T-If2SbBmMzNjVFlY'
const [file,run,sender]=process.argv.slice(2)
must(file&&run&&sender)
const data=readFileSync(file)
must(data.length<12000)
console.log(JSON.stringify(inspect(JSON.parse(data),key,run,sender==='unsigned'?'':sender),null,2))
