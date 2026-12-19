import {history} from '../history/sdk.mjs'
import {home,must,stamp} from '../mesh/wire.mjs'
import {controller,screen} from './client.mjs'

export function remoteControl(me,peer,pins,transport=fetch){
 const address=me.address,node=pins[home(address)]
 must(node&&(!me.homeKey||node.key===me.homeKey)&&me.signing.key===address.split(':')[2],403)
 return controller({
  address,peer,pins,history:history(me,peer,pins,transport),
  sign:(kind,fields)=>stamp(me.signing,kind,fields),
  transport:(path,init)=>transport(node.url+path,init)
 })
}
export function temporaryScreen(name,pins,transport=fetch){
 must(Object.hasOwn(pins,name))
 return screen({home:name,pins,transport:(path,init)=>transport(pins[name].url+path,init)})
}
