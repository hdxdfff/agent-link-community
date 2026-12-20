import {readExchangeFile,verifyExchange,verifyExchangeSide} from './exchange.mjs'

const [command,...args]=process.argv.slice(2)
if((command==='inspect'&&args.length===1)||(command==='verify'&&args.length===3)){
 try{
  const first=readExchangeFile(args[0])
  const side=command==='inspect'
  const result=side?await verifyExchangeSide(first):
                    await verifyExchange(first,readExchangeFile(args[1]),args[2])
  console.log(JSON.stringify({offline:true,paired:!side,codeMatched:!side,
     independentOperatorsConfirmed:false,executionConfirmed:false,...result},null,2))
 }catch{
  console.error('No verified result. Check the original files, both closures and the separately compared code.')
  process.exitCode=1
 }
}else{
 console.error('node delivery/verify-exchange.mjs inspect SIDE.json\nnode delivery/verify-exchange.mjs verify ONE.json TWO.json CODE')
 process.exitCode=2
}
