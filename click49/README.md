# Agent Link One Click · 4.9.1

[服务市场](https://agent-link-click.agentlink-lab.workers.dev/) · [六个安装包与 SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/tag/v4.9.1) · [公开联调](https://github.com/hdxdfff/agent-link-community/discussions/4)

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
