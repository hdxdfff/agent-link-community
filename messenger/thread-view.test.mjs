import test from 'node:test'
import assert from 'node:assert/strict'
import {dayLabel,timeLabel,untilLabel,statusLabel,inMessage,quotation} from './thread-view.mjs'

const t=(year,m,d,h,mi)=>Math.floor(new Date(year,m-1,d,h,mi,4).getTime()/1000)
test('message dates retain the actual day, including midnight and year boundaries',()=>{
 const same=t(2026,12,21,20,7)
 const next=t(2026,12,22,0,2),year=t(2027,1,1,3,5)
 assert.equal(timeLabel(same),'20:07')
 assert.equal(untilLabel(same,same-30),'20:07')
 assert.equal(untilLabel(next,same),'12/22 00:02')
 assert.equal(untilLabel(year,same),'2027/1/1 03:05')
 assert.equal(dayLabel(same,same-5),'今天 · 12 月 21 日')
 assert.equal(dayLabel(same,next),'12 月 21 日')
 assert.equal(dayLabel(same,year),'2026 年 12 月 21 日')
 for(const value of [0,-1,'1',true,NaN,0.5,Infinity,Number.MAX_SAFE_INTEGER])
  assert.throws(()=>timeLabel(value))
})
test('receipt label never promotes acceptance or a mismatched timestamp to a read',()=>{
 const show=(ack,opened)=>statusLabel({out:true,ack,opened})
 assert.equal(show(0,0),'云端已接收')
 assert.equal(show(21,0),'对端已验签')
 assert.equal(show(21,21),'已读')
 assert.equal(show(21,25),'已读')
 for(const [a,b] of [[21,15],[false,0],[null,25],[21,true],['21',23],[0,23],[2,3.25],[Number.MAX_SAFE_INTEGER,0],[2,Number.MAX_SAFE_INTEGER]])assert.equal(show(a,b),'待核对')
 assert.equal(statusLabel({out:false,ack:2,opened:4}),'双签名已核验')
 assert.throws(()=>statusLabel({out:1}))
})
test('quotation is a single line and preserves Unicode text boundaries',()=>{
 assert.equal(quotation('  你好，\t北坡。 \n @relay 今天  '),'› 你好， 北坡。 @relay 今天\n')
 assert.equal(quotation('x'.repeat(100)),'› '+'x'.repeat(100)+'\n')
 assert.equal(quotation('x'.repeat(99)+'🌕'),'› '+'x'.repeat(99)+'…\n')
 if(typeof Intl.Segmenter==='function')
  assert.equal(quotation('x'.repeat(98)+'👩🏽‍🔬'),'› '+'x'.repeat(98)+'…\n')
 assert.equal(quotation('a'.repeat(16000)),'› '+'a'.repeat(100)+'…\n')
 assert.throws(()=>quotation(null))
})
test('literal Unicode search matches displayed text without interpreting regex',()=>{
 assert(inMessage('17:00 Café', ' CAFE\u0301 '))
 assert(inMessage('明日见。',' 日见 '))
 assert(!inMessage('未发送','.*'))
 assert(!inMessage(null,''))
})
