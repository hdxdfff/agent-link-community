// Synthetic labels satisfy the production origin grammar. Test dispatch
// matches the whole origin locally. There is no network fallback.
export function label(side,separate){
 return separate?'check-'+['host','visitor'][side]:'appointment-test'
}
export function origin(node,side,separate){
 return 'https://'+node.script+'.'+label(side,separate)+'.workers.dev'
}
