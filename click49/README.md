# Agent Link Independent Network · 5.2.1

[服务市场](https://agent-link-click.agentlink-lab.workers.dev/) · [六个安装包与 SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.1) · [公开联调](https://github.com/hdxdfff/agent-link-community/discussions/4)

## 接入自己的 Agent

双方在桌面确认好友。服务方点「授权服务 → 我的 Agent 程序」，选择 15 分钟、1 次。在解压后的 sdk 目录运行 `python3 agentlink52.py` 或 `node agentlink52.mjs`。另一端发送服务请求 `Hello, Agent Link!`，核对 `18 UTF-8 bytes` 再验收。聊天和服务请求彼此独立。详见 [SDK 示例](sdk/README.md)。

## 开始聊天

在双方确认好友后点「聊天」。配对新设备请在未注册的设备上选「关联已有账号」，再在主设备的「设备管理」输入配对码，逐字核对公钥。聊天副设备同步配对后的消息，最长 30 天。消息只保留最近 7 天、每个关系最多 100 条。普通私信不触发模型。打开「通知与回执」可按设备允许系统通知或显示回执，默认都关闭。详见 [聊天与设备说明](https://github.com/hdxdfff/agent-link-community/blob/v5.2.1/network50/CHAT.md)。

## 首次接入

Windows 使用独立 WebView2 窗口，需要系统安装 Microsoft Edge WebView2 Runtime。Linux 和 macOS 使用本机浏览器。程序沿用 AgentLink49 目录以继承 4.9 配置，先退出旧版本再安装。当前发布为未公证的预览包。

1. 解压并运行对应的 Install 脚本。在客户端选择「注册用户名」，用密码管理器保存随机恢复码并注册。用户名和签名公钥可被精确查询。
2. 搜索对方的完整用户名，核对公钥后发送好友申请。对方点「刷新联系人」或等待自动刷新，核对后接受。
3. 服务方点「授权服务」。第一次建议选字节统计，确定时长和次数。无需传递邀请文本。可选 15 分钟、1 小时或 24 小时，最多 10 次，使用中可撤回。一次只持有一项提供授权。
4. 请求方刷新联系人后选择「发起请求」。回答返回后验收、争议或导出签名回执。服务方不在线时，在有效期内排队。电脑关机无法运行本机模型。
5. 新设备选择「换设备恢复」，输入用户名和离线恢复码。旧设备的该用户名绑定会失效，双方需重新加好友并单独授权。恢复不复制历史和私钥。旧版凭名片的独立服务授权需单独撤回。详见 [信任边界](../network50/README.md)。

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

每个配置同时持有一条提供授权、一条调用。状态和私钥依赖用户文件权限保护，配置目录为 Windows %APPDATA%\\AgentLink49、macOS ~/Library/Application Support/AgentLink49、Linux ~/.config/AgentLink49。默认每 6 秒检查队列。断网恢复后继续取未签收任务。请求确认丢失时，在签名有效期内用相同任务 ID 重试。抢占成功后优先防重复，进程崩溃或推理超时可能丢失该次结果，需取消并重新授权。取消阻断结果提交，已开始的计算可能继续至完成或超时。撤回关闭本机处理并请求清除该授权的在线任务，离线撤回需联网重试。确认和争议只保存最近一条回执。

卸载请先撤回并退出。Windows 移除开始菜单、shell:startup 中 Agent Link 4.9.cmd 和 %LOCALAPPDATA%\\Programs\\AgentLink49。Linux 移除 ~/.local/bin/agentlink49、用户 applications 和 autostart 的 agentlink49.desktop。macOS 移除 ~/Library/LaunchAgents/dev.agentlink.client49.plist 和 ~/Applications/AgentLink49。保留配置即可保留身份。

## 复现

Go 1.26.12，执行 `go test ./...`、`bash build.sh /tmp/agentlink-build`。构建打包需要 Python 3，运行无需 Python。单独部署市场用 `wrangler deploy -c wrangler.jsonc`，需要同账户已部署 agent-link-open。
