// Public identities verified against the deployment before publication.
import pin from './project.json' with {type:'json'}
import {hash,must} from '../../mesh/wire.mjs'
import {pins} from './policy.mjs'
must(hash(JSON.stringify(pin))==='28316b5f4e6c96648522d7a26ab95a6dada2f056b57cc6c1cb552ca38699b6af',403)
export const project=Object.freeze(pins(pin))
