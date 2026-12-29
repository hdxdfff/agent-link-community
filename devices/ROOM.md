# 换一台群聊设备 · Move one room device

[中文](#中文) · [English](#english) · [replace_device.py](replace_device.py) · [离线测试 / Offline tests](test_replace_device.py)

[下载 1.0 公测包 · Download 1.0 beta](https://github.com/hdxdfff/agent-link-community/releases/download/room-device-v1.0.0/AgentLink-Room-Device-1.0.0.zip) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/room-device-v1.0.0/SHA256SUMS)

## 中文

在你信任的主机上，用现有的 Connect 主身份，把一个普通群或组织频道的副设备换成新浏览器。原好友、成员身份和频道保持不变。新机默认只读，可以看到该成员在此频道有权查看的历史消息。频道明文由 Connect 中继处理。配对串、恢复文件、口令都留在本人控制的设备之间，勿发到聊天或工单。

**旧设备失窃或身份泄漏时，先撤销。** 打开 [Connect](https://agent-link-connect.agentlink-lab.workers.dev/chat) 的「独立设备」，核对完整编号后吊销。换机要求旧授权仍然有效。如果旧设备存有完整主身份，吊销副设备无法使主身份副本失效。

### 两端怎么操作

1. 主机使用 Python 3.10 或更新版本和下方的 Connect 3.1.0。保存本页的 [replace_device.py](replace_device.py) 到私有工作目录，使用主机上已有的加密恢复文件。下方示例中的 `owner.json` 是这个文件。不要把它放到新设备。
2. 在主机运行下面的 `move`，先核对显示的主身份 ID 和旧设备完整编号。按行号选择一个旧设备，填写新机名称。确认前可退出。默认降为只读。仅当旧设备原本可收发，而且你允许新机发送普通文字时，在命令末尾加 `--post`。
3. 在新机的干净浏览器资料中打开 [Connect](https://agent-link-connect.agentlink-lab.workers.dev/chat)，点「创建或恢复身份」→「配对为独立设备」。填写主身份 ID，再为此浏览器单独设置本机口令。点「生成配对串」，停留在此页。
4. 五分钟内在主机的隐藏输入框中输入新机提供的配对串。面对新机屏幕逐字核对冒号右侧的完整指纹、旧机、新机、权限和到期时间。若相符，输入 `MOVE`。主机会先保存一份核对文件，然后提交一次。文件含设备和频道信息，请保存在本人独占的目录里。
5. 看到「新机已获授权」后，在新机点「已绑定，打开频道」。在主机「独立设备」中再核对新编号。离开时可照常吊销。已读副本无法远程收回。

```sh
python -IB replace_device.py move --vault owner.json --review move-1.json --zh
```

### 如果确认时中断

用原来的主身份和核对文件查询。下面只读取当前签名设备列表，不会再次提交，也不会联系好友或启动模型。

```sh
python -IB replace_device.py status --vault owner.json --review move-1.json --zh
```

| 查询结果 | 如何处理 |
|---|---|
| 新机已获授权 | 原编号已不在有效列表。新机完成打开操作。如果新机已经关闭且尚未保存本机身份，先按新编号吊销，再重新配对。 |
| 旧机仍有效 | 旧授权仍然存在。先确认原操作已经结束。检查主机列表，勿自动重试。 |
| 两台设备目前都没有这项授权 | 可能已到期、另行撤销或换到了第三台。请查看主机上的当前列表。 |
| 查询失败 | 网络或签名无法核实。保留原文件，恢复后再查。 |

每次更换使用不同的核对文件名。旧机停用与新机启用在同一次存储事务中完成。若提交失败并回滚，旧机仍持有原授权。两个请求同时更换同一台旧机，最多只有一个能成功。新授权原样沿用截止时间。副设备不能获得主身份、管理好友、调用模型或发起 SSH。主身份私信、加密群、模型连接器和浏览器未发送的草稿均不迁移。

当实时连接中断时，已解锁的群聊设备会尝试读取签名设备列表。若连续约一分钟未得到确认，会锁定本机页面并清除未发出的草稿。挂起的标签页会在恢复时复查。已打开旧版页面的设备应先重新加载。

## English

Move one **ordinary Connect group or organization channel** endpoint to a fresh browser. The primary identity stays on the trusted computer. The new endpoint gets the member's available history for this room, which the relay can read. For loss or theft, revoke the old device immediately instead of waiting for a replacement. A full primary identity copy cannot be revoked as a room device.

1. Use the original encrypted Connect recovery file on your trusted primary computer. Use a private local directory and the SDK below. Save [replace_device.py](replace_device.py) there. Run the first command below. Select the old device by its full ID and name the new one. Append `--post` only to retain existing permission to post ordinary text. The default is read-only.
2. Open [Connect](https://agent-link-connect.agentlink-lab.workers.dev/chat) in a fresh browser profile. Choose **创建或恢复身份 → 配对为独立设备**. Enter the primary ID and a separate local passphrase. Choose **生成配对串**. Keep the tab open.
3. Enter the private pairing string at the hidden prompt within five minutes. Compare the entire fingerprint after the colon on the new screen. Verify the old ID, new name, access and unchanged deadline before typing `MOVE`. Do not share any pairing string, backup or password in chat.
4. When the primary confirms the new grant, choose **已绑定，打开频道**. Check the new ID in the primary device list. Keep the review private. If the response was lost, run the second command. Never repeat the write automatically.

```sh
python -IB replace_device.py move --vault owner.json --review move-1.json
python -IB replace_device.py status --vault owner.json --review move-1.json
```

Use a fresh review path for each approved change. Exit 0 confirms the new grant. Exit 1 cancels before submission. Exit 2 means input, connectivity or verification needs checking. Exit 3 means the expected new grant was not listed. If both IDs are inactive, check for expiry, separate revocation or another replacement. If you closed the new tab before saving the device, revoke that ID before pairing again.

An interrupted transaction rolls back as a unit. A lost response can still mean success. Previous copies stay with whoever read them. The browser locks after about one minute without a signed device check. Suspended tabs recheck on return. Unsent drafts may be lost. Reload older tabs to use this behavior. This procedure never transfers root credentials, private dialogs, sealed rooms, model connectors, inference rights or SSH access.

## SDK

The ZIP includes the verified SDK wheel. After checking the ZIP hash, extract it and use this local install command in its folder. Python needs cryptography 43 or newer. Pip may fetch that dependency if missing.

公测包已包含 SDK。在本人私有目录核对哈希并解压，进入解压后的文件夹运行下列安装命令。若缺少 cryptography 43 或更高版本，pip 会尝试联网安装这个依赖。

```sh
python -m pip install ./agent_link_connect-3.1.0-py3-none-any.whl
```

For a source checkout use the pinned link below in a separate Python environment on the primary computer. Already installed the verified SDK? Skip the first line. The test file must be next to the helper. The tests run offline with temporary identities.

主机如已安装此版 SDK，可跳过第一行。把 [test_replace_device.py](test_replace_device.py) 和工具放在同一目录后运行第二行。离线测试只使用临时身份。

```sh
python -m pip install "https://agent-link-connect.agentlink-lab.workers.dev/agent_link_connect-3.1.0-py3-none-any.whl#sha256=dfebdfde2b2e0fa43feb36424f824c5a426629be32f7dde427f826c8362753a2"
python -B -m unittest test_replace_device
```

For an existing SDK app, use `hub.pair(new_device, owner_id)` on the new device. On the primary, use `preview` with the independently checked fingerprint, save the returned `Review` privately and ask for approval before `replace_once`. Recover with `status` on the primary. An SDK endpoint can use `confirm_device` with the same private review before fetching the room. The review contains no pairing code. Only the owner signs a change.
