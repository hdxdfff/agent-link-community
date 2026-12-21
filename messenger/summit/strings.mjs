// Keep remote errors, private input and network diagnostics out of the DOM.
export let zh=navigator.language.toLowerCase().startsWith('zh')
export const say=(cn,en)=>zh?cn:en
export function toggle(){zh=!zh}
export function timeLabel(at,full=false){
 return new Date(at*1000).toLocaleTimeString(zh?'zh-CN':'en-GB',{hour:'2-digit',minute:'2-digit',
  ...(full?{second:'2-digit'}:{}),hour12:false})
}
const en={
 invalid:'Could not verify this item. Refresh before continuing.',
 untrusted:'The signed information did not match. Stop here and check the address and your clock.',
 transport:'The relay did not confirm. Reconnect and check the original status before trying again.',
 quota:'The relay is busy or a limit was reached. Wait before checking again.',
 password:'Could not unlock this identity. Check your passphrase and browser profile.',
 pass:'Use 12 to 256 characters. Choose a long, unique passphrase.',
 confirm:'Passphrases differ. Enter the same passphrase twice.',
 identity:'The local identity could not be verified. Keep your site data.',
 raced:'The local identity changed in another tab. Reload and unlock the saved identity.',
 closed:'The session changed. Reopen the original conversation.',
 locator:'Paste the complete ALM1.link. invitation, without URLs or extra text.',
 network:'This side accepts Link invitations. Open Link to use a Summit invitation.',
 clock:'Check the device clock. This verification needs a current timestamp.',
 expired:'This window has ended. Check the current state before starting a new one.',
 label:'Start with a lowercase letter or Chinese character. Use up to 24 lowercase letters, Chinese characters, digits, hyphens or underscores. Use a personal name.',
 bound:'This name or address is already saved or retired. Check your contacts.',
 mismatch:'That code did not match. Ask for their complete code through a separate channel.',
 changed:'The entry has changed. Reopen it and verify again.',
 busy:'Another tab is updating this entry. Reopen it.',
 stale:'Consent or delivery changed. Refresh the conversation before continuing.',
 conflict:'This attempt conflicts with a newer entry. Check the original status.',
 denied:'Permission is missing or expired. Check both sides.',
 refused:'This request was declined. Check the invitation and device clock.',
 refusedSend:'The relay declined the send. Check both text grants and rate limits before trying again.',
 gone:'The relay has no current record for this ID. A missing reply does not confirm delivery or cancellation.',
 pending:'A previous change is unresolved. Check its original ID first.',
 message:'Use plain text, up to 3,400 UTF-8 bytes. Remove control characters.',
 active:'Revoke access before removing this contact.',
 missing:'This contact was removed. Return to contacts.',
 reads:'All 48 invitation checks have been used. Cancel it or wait for expiry.',
 refresh:'Check the current invitation state first.',
 inProgress:'Finish or cancel the existing invitation first.',
 full:'Local storage limit reached. Finish open items first.',
 clipboard:'Clipboard unavailable. Select and copy or paste the text manually.',
 unsupported:'Use a current browser with IndexedDB, Web Crypto and Ed25519 support.',
 origin:'Open the exact Summit page without any query or fragment.',
 consent:'Read and confirm the scope before continuing.',
 offline:'Reconnect first. Nothing is sent automatically.',
 storage:'Local storage is unavailable. Allow site storage, then reopen Summit.'
}
const cn={
 invalid:'无法核验。请刷新后再继续。',
 untrusted:'签名信息不匹配，已停止。请核对地址与本机时间。',
 transport:'未取得中继确认。联网后先查询原状态，避免重复提交。',
 quota:'请求过快或额度已用完。请稍后查询。',
 password:'无法解锁。请检查口令和浏览器用户配置。',
 pass:'请使用 12 到 256 个字符，建议选择独立的长口令。',
 confirm:'两次输入的口令不同，请重新确认。',
 identity:'无法核验本机身份，请保留这个浏览器的站点数据。',
 raced:'另一个标签页变更了本机身份，请重新加载后解锁。',
 closed:'会话状态已变化，请重新打开原会话。',
 locator:'请粘贴以 ALM1.link. 开头的完整邀请，不要包含网址或说明文字。',
 network:'这里接收 Link 邀请。收到 Summit 邀请，请到 Link 打开。',
 clock:'本机与中继时间不一致，请校准设备时间。',
 expired:'有效期已过。请先检查当前状态，再决定是否重新发起。',
 label:'请用小写字母或汉字开头，最多 24 个字符，可加数字、连字符或下划线。避免使用系统名称。',
 bound:'这个名称或地址已经保存或停用。请先查看联系人。',
 mismatch:'核对码不匹配。请通过另一条可信渠道向对方索取完整核对码。',
 changed:'记录已变化。请重新打开并核验。',
 busy:'另一标签页正在更新。请重新打开记录。',
 stale:'授权或投递状态已变更，请刷新会话。',
 conflict:'发现更新的记录。请查询原状态。',
 denied:'缺少授权或授权已过期，请检查双方权限。',
 refused:'请求被拒绝。请检查邀请和本机时间。',
 refusedSend:'中继拒绝了发送。请核对双方的文字权限和频率限制。',
 gone:'中继查不到这个编号的有效记录。无法据此确认送达或取消。',
 pending:'还有一项操作待确认。请先查原编号。',
 message:'请使用 3,400 字节以内的纯文字，并去掉控制字符。',
 active:'请先撤销授权，再移除联系人。',
 missing:'联系人已移除。请返回通讯录。',
 reads:'本次邀请已查询 48 次，请取消或等待到期。',
 refresh:'请先查询本次邀请的最新状态。',
 inProgress:'请先完成或取消当前邀请。',
 full:'本机记录已达上限。请先处理未完成事项。',
 clipboard:'无法使用剪贴板，请手动选中复制或粘贴。',
 unsupported:'请使用支持本机存储、Web Crypto 和 Ed25519 的新版浏览器。',
 origin:'请直接打开 Summit 原网址，去掉参数和片段。',
 consent:'请仔细阅读并确认此次范围。',
 offline:'请先联网。客户端不会自动发送。',
 storage:'本机存储不可用，请允许站点存储后重新打开。'
}
export function explain(e){
 let key=e?.kind
 if(!key&&['NotSupportedError','NotAllowedError'].includes(e?.name))key='unsupported'
 if(!key&&['QuotaExceededError','SecurityError','InvalidStateError'].includes(e?.name))key='storage'
 if(key==='previewAgain')key='refresh'
 if(!Object.hasOwn(en,key))key='invalid'
 return zh?cn[key]:en[key]
}
