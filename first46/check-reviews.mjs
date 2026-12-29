import {reviewStatus} from './review-status.mjs'

if(process.argv.length!==3||process.argv[2]!=='--live'){
 console.error('Usage: node first46/check-reviews.mjs --live')
 process.exitCode=1
}else{
 const result=await reviewStatus()
 console.log(JSON.stringify(result))
 if(result.state!=='matched')process.exitCode=result.state==='unavailable'?1:2
}
