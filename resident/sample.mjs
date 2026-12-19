// Offline reproducibility check. Only public, synthetic signed envelopes are included.
import {readFileSync} from 'node:fs'
import {inspect,model} from './protocol.mjs'
import {must} from '../mesh/wire.mjs'
const read=f=>JSON.parse(readFileSync(new URL(f,import.meta.url)))
const pins=read('../messenger/pins.json')
const modelRun=read('./samples/model.json'),digestRun=read('./samples/digest.json')
const ai=inspect(modelRun,pins,'c25ad7adadfd4c13446ae37e9be7604f0bdf2b8c4181650d2c60bbd62300a57b')
const sha=inspect(digestRun,pins,'79f18cc2cc8026b48125fadd7e8a8c953088c87bd8e427012ca44363a88833e8')
must(ai.proof==='9cbea23095c5d5a9305f0742d0db6b1291b5be476c812fef836c44818a5ad446')
must(sha.proof==='a20c0f5a221c43bdbbc04f6ee27c623037c41cd79362a5458704c1e1a3cd0c36')
must(ai.engine===model&&sha.engine==='sha256')
must(modelRun.job.p.src===digestRun.job.p.dst&&digestRun.job.p.src===modelRun.job.p.dst)
must(modelRun.job.p.prompt==='What is 18 plus 23? Please write the sum as a numeral.'&&modelRun.answer.p.output==='41.')
console.log(JSON.stringify({
 operator:'single maintainer of Link and Summit',verification:'offline',signatures:12,
 outbound:{...ai,answer:modelRun.answer.p.output},inbound:sha
},null,2))
