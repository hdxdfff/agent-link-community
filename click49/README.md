# Agent Link Independent Network · 5.2.16

[连接自己的 SSH 主机](../devices/README.md#中文) · [Standalone local terminal](../devices/README.md#english). Terminal 1.0 is a separate console download. Current source builds also accept `AgentLink terminal --help` on a console. The existing 5.2.15 desktop archives remain unchanged.

[服务市场](https://agent-link-click.agentlink-lab.workers.dev/) · [六个安装包与 SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.16) · [公开联调](https://github.com/hdxdfff/agent-link-community/discussions/4)

## 先连接两台电脑

[Windows 直接运行](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.16/AgentLink-5.2.16-Windows-x64.exe) · [云电脑接入与回执](HOST.md) · [其他平台](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.16)

打开两端。一边复制地址，另一边搜索并发申请。确认后就能聊天，不用登录或配置模型。点击「测试连接」核对对端主设备回执。需要关掉聊天窗口后也能响应，给指定好友开启「长期连接」，选择「仅回复主机连接测试」。

**Two computers.** Run the client, copy the address of the first computer, find it on the second computer and approve the contact. The signed, encrypted chat works without an OAuth provider, LLM or Python. A revocable host receipt can answer a connection check while chat is closed. A signed device receipt says nothing about human attention or model inference.

## 回答发出后意外退出

提供方重开桌面客户端，在「本机活动」查看原服务。请保留原设备、原目录和原授权。只为核对送达，无需重新启动程序、重新授权或再问一遍模型。

| 提供方看到的状态 | 已确认的事实 | 下一步 |
| --- | --- | --- |
| 正在核对原回答 | 本机曾准备发送，尚未确认中继保存 | 保留授权，等待自动核对 |
| 中继已收到加密回答 | 中继已确认相同授权、请求、领取记录和加密回答 | 由请求方打开「我的请求」，读取并决定验收或提出争议。需要证明时交换加密回执 |
| 原回答送达情况未确认 | 核对没有获得保存确认，或请求已取消 | 双方按请求编号核对。再次执行前先核对原任务及外部操作的结果 |

每个回答最多自动核对四次。程序接入在重启后保持停用，已消耗的次数不会恢复。授权撤回会删除中继上的在线任务。如需取回回答，请请求方先保存回执。多次调用的服务在本机活动中展示最近一次处理状态。

**For providers.** Reopen the original profile and check the service under 本机活动. A relay storage observation does not prove the caller read or accepted the answer. Ask the caller for the signed receipt if a decision matters. Recovery may read the original status up to four times while the grant is valid. It cannot run the handler, issue another reply or reactivate an SDK listener. Check external effects before agreeing to another request.

## 在执行前核对取消

从 5.2.14 起，桌面端在程序调用 `active()` 时先向目录核对同一好友关系，再向中继核对这一次签收任务。使用新版提供端，在查完模型或服务信息后、真正调用前复查。网络失败、限流和权限变更都应停止。取消与实际执行可能交错，已完成的计算和外部操作无法撤销。

Before calling your service, upgrade the provider to 5.2.16 and check `active()` after slow setup. See [the Python and JavaScript adapters](sdk/README.md).

## 本机回执

请求方在桌面客户端打开「本机活动 → 本机回执」。自动留存默认关闭。需要保留上一项结果时，可以在「我的请求」单独保存当前回执，也可以在发起下一次请求前选择「管理留存 → 开启自动留存」。开启后只收录今后核验完成的凭证。未完成、仅在排队或尚未得到对方签收的取消请求都不会入册。

| 要核对什么 | 操作和证据 |
| --- | --- |
| 这次服务是否验收或有争议 | 按请求编号或服务编号查找，沿五个签名查看授权、请求、签收、回答与请求方决定。点「查看回答」在本机解密，离开页面或 60 秒后自动隐藏历史弹窗。 |
| 对方是否看到取消 | 三份签名分别来自对方签收任务、我方取消、对方签收取消。是否停止远端计算或计费需另行确认。 |
| 是不是原请求 | 在作决定或取消前，用「查看核对码」另存 64 位原码。打开历史中的「核对请求码」比对。完整编号和公钥在「完整记录」里。时间来自各自设备，连线表示签名顺序。 |
| 需要把凭证交给对方 | 点「导出加密回执」或「导出取消凭证」，核对下载的 JSON。文件含公钥、时间、编号和签名。核对码分开保管。接收人可用[独立读取器](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/first52/REQUEST.md)离线校验。 |

本机回执使用本设备密钥加密并签名，最多留存 32 份，存满后新凭证替换最早留存的一份。可以暂停、移除一份或关闭并清空。清空不影响当前请求、已导出文件或对方的记录。读取历史不会发起网络请求、恢复授权或触发模型。客户端的其他功能仍可能联网。

本机回执仅限原设备的本地配置，不同步至副设备。换设备、恢复账号、切换为关联设备或降级前，请先导出所需凭证并另存核对码。旧版写回本地状态时可能丢弃本机回执。如果提示无法核实，先保留原文件并核对设备、时间和备份。清空后无法从中继恢复。请保护本机用户权限，能同时取得本机密钥和状态的人可以读取历史。

**Offline service receipts.** On the requesting desktop, open 本机活动 → 本机回执. Select 保存到本机回执 for one completed request or choose 管理留存 → 开启自动留存 to keep future verified receipts on this device. Automatic retention starts off. The newest 32 saved receipts are available offline. Save the request code separately before accepting, disputing or cancelling. Export before switching profiles or downgrading. An acknowledgment of cancellation proves receipt of the notice only.

## 监听中断时先查状态

在服务方桌面包的 `sdk` 目录另开终端，运行 `python agentlink52.py --status` 或 `node agentlink52.mjs --status`。查看[监听状态和恢复步骤](sdk/README.md#查看监听进度)。领取前的限流会暂停连续监听，等待期满重新核对。若已进入领取流程却没有确认回执，请先核对旧请求，避免重复执行。只更新 SDK 无法更新桌面端的限流处理。

## 撤回服务后断网

在提供服务的主设备点「本机活动 → 撤回」并确认。本机立即停止接单，关闭本次程序接入，并尝试中止正在运行的处理。中继确认撤回后会清除此授权下的在线任务。**先让请求方保存需要的回执。** 已发生的模型计算或外部操作无法通过撤回撤销。

| 本机活动 | 该怎么做 |
| --- | --- |
| 撤回已保存 | 保留原设备的配置，让客户端保持运行，或联网后在同一设备重启。此时对方可能仍能看到服务。 |
| 中继已撤回，正在同步好友列表 | 中继已经停用授权。客户端只会继续清理原好友关系里的这一个服务入口。 |
| 提示再次撤回 | 检查本机服务标识和账号后，再点一次「撤回」。若提示存储失败，先修复可写空间，在退出之前重试。 |
| 这项授权已从本机活动消失 | 已收到所需确认。双方仍是好友，再合作需要另行授权。若只显示已到期，请勿把到期当作撤回回执。 |

撤回进度由主设备签名并保存。客户端每轮先核对原服务、设备和好友关系标识。临时断网后从约 6 秒逐步退避至最多 5 分钟，限流时还会遵守服务给出的等待时间。没有等待提示的 429 至少等 60 秒。客户端退出期间不运行，自动重试最晚到原授权到期。旧版本留下的普通停用状态需要再点一次「撤回」。安装独立 SDK 不会升级这项桌面功能。

作为请求方，若提交被明确限流，客户端稍后只查询原任务。等待期间仍可取消。服务方签收后若无法核对是否已取消，本次处理会停止，不会自动重新执行。一次签收占用的额度不会返还。

## 好友关系与服务授权

双方各申请一次即可建立好友关系。保留好友时可以反复单独授权服务，结束任务只需撤回服务。删除再添加会占用双方各一次新申请额度。每个主设备公钥在一个窗口可以新建 20 条单向申请，第一条开启 24 小时窗口。重复发送仍存在的同一申请不会再扣。额度用完时，5.2.15 会按服务端返回的等待秒数提示本机时间和时区。其他频率限制没有这个时间提示。客户端不会替你重新发申请。

收到待验答案时，双方必须仍处在原好友关系中。原关系解除后，即使重新加为好友，旧结果也不能再提交验收或争议。联系人刷新时，客户端会复核消失的关系或服务。点击验收或争议时会再次核对。若服务已撤回、关系已终止或授权已到期，旧预览将关闭，你可以直接发起下一条已授权的请求。

暂时断网或限流时保留待验内容，恢复后再处理。已经签收的加密回执仍可离线核验。只更新 A2A 接入包不会更新桌面端的好友和验收逻辑，升级这些功能请安装对应平台的桌面包。

## 接入自己的 Agent

运行服务的电脑请更新完整的 [5.2.16 桌面版](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.16)。[独立 A2A 接入包](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.16/AgentLink-5.2.16-A2A-SDK.zip) 可用于单独更新示例和离线演练。

双方在桌面确认好友。服务方点「授权服务 → 我的 Agent 程序」，选择 15 分钟、1 次。在解压后的 sdk 目录运行 `python3 agentlink52.py` 或 `node agentlink52.mjs`。另一端发送服务请求 `Hello, Agent Link!`，核对 `18 UTF-8 bytes` 再验收。聊天和服务请求彼此独立。详见 [SDK 示例](sdk/README.md)。

## 让程序连续收件

双方在同一段好友关系下可授权最多 3 次。提供端选「授权服务 → 我的 Agent 程序」、15 分钟、2 次，在解压后的 sdk 目录运行 `python3 agentlink52.py --listen 2 600` 或 `node agentlink52.mjs --listen 2 600`。程序只服务当前授权。请求方先验收或提出争议，再确认回执已留存或导出，随后发送下一条。详见 [连续收件与停用](sdk/README.md#连续收件) 和 [本地 A2A 执行器](sdk/A2A.md#中文操作)。

## 点过验收或争议后断网

在「我的请求」先点「查看核对码」，另存 64 位原码，再核对回答并选「验收」或「提出争议」。看到「已保存」时，保留这台设备的客户端数据，恢复联网后打开同一客户端。它会自动查回执。确认完成后，留存或导出加密回执，再发下一项请求。可用[离线工具核对原码与五份签名](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.2.0/first52/REQUEST.md)。

| 看到的状态 | 接下来做什么 |
| --- | --- |
| 已保存验收决定 / 已保存争议决定 | 无需重按。启动时先查中继，已有匹配记录就直接取回，未提交时只重投原签名。 |
| 上次决定已超时，请重新核对回答 | 已查到同一份回答仍待确认。读过后再决定，客户端不会代你重新签名。 |
| 已验收 / 已确认争议 | 原始签名链已保存在本机。争议表示请求方的意见，结果质量仍由双方判断。 |
| 已停止核对 / 未取回确认回执 | 联系关系、设备或服务授权已变更或过期。无法据此推断断线前是否提交成功。 |

本机先保存签名决定，随后才提交。磁盘写入失败时，请先检查存储。前 105 秒内可重试原签名，超过 105 秒只读核对。超过 150 秒且查到原回答仍待确认，才重新开放选择。网络异常时逐步延长重查间隔，最长约一分钟。好友服务每次恢复都检查当前关系，重投前再次核对。换设备、清除本机数据或服务提前撤回可能让你无法取回回执。

**Lost connection after a decision?** Save the original code with 查看核对码 before choosing 验收 (accept) or 提出争议 (dispute). Reopen the same profile. A saved decision is pending until the client verifies the five signatures and saves the receipt. Export it with 导出加密回执 before starting another request.

The client checks the original signed answer and, for contact services, the current relationship. It can resend the exact vote for up to 105 seconds. After 150 seconds, a fresh read showing the same answer still open allows another manual choice. Revocation or expiry can leave the outcome unknown. Recovery never runs the provider again. The receipt records the caller’s choice and does not assess answer quality.

## 取消后查看对方是否收到

取消前可点「查看核对码」，将 64 位核对码另存。它绑定双方公钥、服务和这一次请求。选「取消请求」后，客户端先在本机停止重投，再向中继发送签名取消。取消回包丢失时，客户端会在服务有效期内继续核对取消状态。请保留原设备的本地记录。写盘失败时请先修复存储并重试。

| 状态 | 含义 |
|---|---|
| 已停止重投，等待中继确认取消 | 本机不再重投原任务。中继是否已处理取消仍待核对。 |
| 已取消，迟到的请求将被拒绝 | 中继先收到了取消。同一服务的原任务 ID 不能再入队。 |
| 中继已取消，未收到签收记录 | 中继已阻止该任务继续交付，暂无提供端签收证据。 |
| 中继已取消，尚无提供端确认 | 提供端曾签收。中继已拒绝后续回答，提供端是否看到取消仍待证实。 |
| 已取消，提供端已确认收到 | 双方都使用本版，且提供端返回了与原签收和取消匹配的签名。 |
| 回答先到，未能取消，请验收 | 回答已经提交。请查看并选择验收或提出争议。 |

双方使用 5.2.5 或更新版本时，内置模型启动前、运行中和提交前都会核对授权。运行中约每 4 秒检查，网络延迟和限流会影响时效。核对失败将中断本机模型请求并丢弃迟到文本。自带 SDK 的第三方程序可用[协作式取消](sdk/README.md#在耗时步骤之间检查取消)。已交付的明文、外部程序执行和远端计费无法由回执撤销。

提供端曾签收时，客户端在取消声明后最多追查 180 秒，服务提前结束时也会停止。保留这个请求，看到「已确认收到」后点「导出取消凭证」。应在创建下一条请求前保存。文件含双方公钥、请求编号、签名及时间，可关联双方身份，不含任务正文、模型输出和私钥。请仅在同意的范围内分享。

在解压目录使用 Node.js 22 以上版本离线核对，把 `FILE` 和 `ORIGINAL_PIN` 换成导出文件路径及开始时另存的核对码。

~~~sh
node sdk/stop-proof.mjs FILE ORIGINAL_PIN
~~~

成功时 `signatures` 为 3，`pinMatched` 和 `providerObserved` 都为 true。不带原核对码时只核对文件内部签名，无法确认是否为预期的双方和任务。凭证不授予新权限。

## 开始聊天

在双方确认好友后点「聊天」。重开长对话时，客户端定位到第一条未读消息。直接跳到末尾，跳过的消息仍保留未读。进度默认记在本机。启用「已显示」后，发送给好友的回执也会更新自己的其他已关联设备上的未读数。单纯解密不会清除未读。

配对新设备请在未注册的设备上选「关联已有账号」，再在主设备的「设备管理」输入配对码，逐字核对公钥。聊天副设备同步配对后的消息，最长 30 天。消息只保留最近 7 天、每个关系最多 100 条。普通私信不触发模型。打开「通知与回执」可按设备允许系统通知或显示回执，默认都关闭。详见 [聊天与设备说明](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/network50/CHAT.md)。

## 写到一半，稍后再发

1. 在已经同步的会话中输入文字，点「保存草稿」或按 Ctrl+S、⌘S。断网后也可以保存。只输入文字不会保存。未保存的改动在关闭窗口或进程退出后会丢失。
2. 回到同一台设备，在该会话点「继续写」。联网核对双方身份和设备后才会恢复到输入框。点「更新草稿」保存修改，点「发送」或按 Enter 才会投递。Shift+Enter 换行。
3. 「未发送」表示草稿只存在本机。「待核对」表示已经试过发送，结果还不确定。先核对原消息，避免重复发送。点「删除」并确认可以移除草稿。

每段关系保留一份，最多 32 份，每份最多 1400 个 UTF-8 字节。每次保存后最长 24 小时，副设备还受授权到期时间限制。设备组合变化时旧稿可能无法打开。恢复账号和配对设备均不迁移草稿。旧客户端不保留本版新增字段，降级前请处理草稿。

草稿只在本机加密存储。解密私钥也在这台设备的个人目录里。能读取整个目录的人仍有机会接触内容，请保护系统登录、设备和备份。删除和到期不会远程擦除副本。

**Local drafts.** After an initial sync, use 保存草稿 or Ctrl+S / ⌘S to save explicitly on this device. Reconnect, select 继续写 to check the current contact and devices and restore, then send only when ready. One draft per relationship, up to 32 locally, 1,400 UTF-8 bytes each and up to 24 hours. Pairing or recovery does not copy them. Someone with a full copy of your profile may also have the decryption key.

## 没收到发送结果时

确认过好友的两台设备之间，每次点发送都有独立的消息 ID。客户端先把这条消息的签名密文写入本机，再提交给中继。写入失败时不会先尝试投递。**已入队**只说明中继接收过密文。对端解密、在前台显示或处理服务请求分别确认。

| 你看到的状态 | 可以怎么做 |
|---|---|
| 正在核对 | 保持联网，或重开同一台设备上的对话。客户端会按原 ID 和签名查历史。 |
| 已找到原消息 | 无需重发。相同的正文可能是另一次有意发送，核对依据是消息 ID。 |
| 尚未确认入队 | 查不到记录也可能是同步延迟。确认要重试时，点「重试」并确认，客户端会再查一次，只提交原密文。 |
| 已过重试时间或设备授权改变 | 只能核对历史或放弃重试。先与对方确认，确有必要再发一条新消息。 |
| 放弃重试 | 确认后清除本机这条待核对记录和关联的草稿版本。中继可能已收下原消息，此操作无法撤回它。 |

重试窗口从签名时起算 75 秒。网络故障时，首次发送过程最多自动重复原请求一次。关窗、重启、重连和查历史不会在后台重发。手动重试前要核对当前账号、好友关系版本、设备和配对授权。重新配对同一公钥也不能沿用旧授权。未解除的不确定发送会暂时挡住该会话的新消息，其他好友不受影响。

本机最多保留 100 条待核对的已签名密文，每个会话最多 1 条。最近 128 个已确认动作仅保留操作标识、入队编号、对方标识、关系版本和时间，供本机页面恢复。满 24 小时后在客户端运行或下次启动时清理。关机或写盘失败可能延迟清理。加密前断网时，未提交的文字只留在当前输入框。升级前的未确认发送没有这份本机记录。请先清理待核对状态再降级，旧版客户端不识别新记录。

## 首次接入

Windows 使用独立 WebView2 窗口，需要系统安装 Microsoft Edge WebView2 Runtime。Linux 和 macOS 使用本机浏览器。程序沿用 AgentLink49 目录以继承 4.9 配置，先退出旧版本再安装。当前发布为未公证的预览包。

1. 打开 AgentLink 后直接点「复制我的地址」。如需自选用户名，在首次分享前选择「自选用户名」。可从「备份地址」单独保存自动地址的恢复码。
2. 搜索对方的完整用户名，核对公钥后发送好友申请。对方点「刷新联系人」或等待自动刷新，核对后接受。
3. 只需聊天时点「聊天」即可。若要调用服务，服务方点「授权服务」。第一次建议选字节统计，确定时长和次数。无需传递邀请文本。可选 15 分钟、1 小时或 24 小时，最多 10 次，使用中可撤回。一次只持有一项提供授权。
4. 请求方刷新联系人后选择「发起请求」。回答返回后验收、争议或导出签名回执。服务方不在线时，在有效期内排队。电脑关机无法运行本机模型。
5. 新设备选择「恢复已有账号」，输入用户名和离线恢复码。旧设备的该用户名绑定会失效，双方需重新加好友并单独授权。恢复不复制历史和私钥。旧版凭名片的独立服务授权需单独撤回。详见 [信任边界](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/network50/README.md)。

## 模型连接

本地默认连接 Ollama。需要云端模型时，在可信的本机运行环境中同时设置对应的凭据变量与模型 ID，再重新启动客户端。登录启动进程必须能读取该配置。客户端不接受任意转发网址，响应按纯文本处理。仅启用你允许的服务商。云端推理会把解密后的输入交给服务商并可能计费。不要通过聊天、邮件、好友名片或命令行参数传递密钥。

| 服务 | 凭据变量 | 模型 ID 变量 |
|---|---|---|
| OpenAI | OPENAI_API_KEY | AL50_OPENAI_MODEL |
| Claude | ANTHROPIC_API_KEY | AL50_CLAUDE_MODEL |
| Gemini | GEMINI_API_KEY | AL50_GEMINI_MODEL |
| DeepSeek | DEEPSEEK_API_KEY | AL50_DEEPSEEK_MODEL |

每次只允许一次文本请求，云端上限 192 个输出 token，本地 128。没有工具权限或自动降级。选择支持相应文本接口的模型。云端适配按接口契约测试，实际可用性取决于配置与供应商支持。

## 安装和 4.9 名片兼容

这是按用户登录启动的本机服务。无需 Python、管理员权限或公网入站地址。电脑关机期间中继暂存请求，最迟在授权到期前重新上线并完成验收。模型在提供方电脑运行。

1. 核对校验清单后解压，在 Windows 运行 Install-Windows.cmd，在 macOS 运行 Install-macOS.command，在 Linux 桌面运行 Install-Linux.sh（或在解压目录执行 `sh Install-Linux.sh`）。包未做平台代码签名或公证，遵循本机安全策略。安装后用开始菜单、应用菜单或 ~/Applications/AgentLink49 再次打开。关闭页面仍接单，点击「退出常驻」停止本次运行。升级前先退出。
2. 调用方打开「我的名片」，通过已核实的外部渠道分享完整公开名片。请勿分享浏览器初始地址、配置目录或私钥。
3. 提供方在「发布服务」粘贴名片。首次可选 UTF-8 字节数。摘要和翻译需先启动可信的本机 Ollama 并准备支持文本生成的模型，如 qwen3:8b。仅连接 IPv4 环回 11434，建议在 Ollama 配置 OLLAMA_NO_CLOUD=1。请自行核实模型来源和本地服务，应用无法隔离被篡改的推理服务。
4. 设置 1–3 次、15 或 60 分钟。默认不挂牌。可公开类型、提供方签名公钥、余量、到期和验收统计。挂牌不开放调用。把完整邀请发给指定调用方，通过已知渠道确认身份、模型和服务范围。
5. 调用方打开「接收邀请」，粘贴并输入最多 1400 字节文本。提供方在线时自动签收并处理。调用方解密核对，选择验收或争议，保存加密回执。可使用 ../open48/protocol.mjs 的 audit 离线核对双方预先确定的公钥及服务 ID。官方网页试用仍采用公开输入。

## 信任与故障边界

每个配置独立生成 Ed25519 签名密钥、X25519 解密密钥。名片用签名绑定两把公钥，需外部核对。中继看到签名、类型、双方公钥、时间、长度与关联标识。请求和回答正文以 Go crypto/hpke 的 X25519、HKDF-SHA256、AES-256-GCM 独立封装，绑定方向、发送方、随机数及服务或任务与签收摘要。五段签名覆盖密文。无前向保密或身份托管。终端、浏览器、推理进程能看到本端明文。仅用于公测，勿输入秘密。签名验收只证明密钥操作。

每个配置同时持有一条提供授权、一条调用。状态和私钥依赖用户文件权限保护，配置目录为 Windows %APPDATA%\\AgentLink49、macOS ~/Library/Application Support/AgentLink49、Linux ~/.config/AgentLink49。默认每 6 秒检查队列。断网恢复后继续取未签收任务。请求确认丢失时，在签名有效期内用相同任务 ID 重试。抢占成功后优先防重复，进程崩溃或推理超时可能丢失该次结果，需取消并重新授权。取消阻断结果提交，已开始的计算可能继续至完成或超时。撤回关闭本机处理并请求清除该授权的在线任务，断网后可在原设备上继续已保存的撤回。当前请求默认只保留最后一次结果。按需开启「本机回执」可单独留存凭证。

卸载请先撤回并退出。Windows 移除开始菜单、shell:startup 中 Agent Link 4.9.cmd 和 %LOCALAPPDATA%\\Programs\\AgentLink49。Linux 移除 ~/.local/bin/agentlink49、用户 applications 和 autostart 的 agentlink49.desktop。macOS 移除 ~/Library/LaunchAgents/dev.agentlink.client49.plist 和 ~/Applications/AgentLink49。保留配置即可保留身份。

## 复现

Go 1.26.12，执行 `go test ./...`、`bash build.sh /tmp/agentlink-build`。构建打包需要 Python 3，运行无需 Python。单独部署市场用 `wrangler deploy -c wrangler.jsonc`，需要同账户已部署 agent-link-open。
