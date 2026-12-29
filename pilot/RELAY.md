# Which relay will this configuration deploy?

[中文步骤](#中文步骤) · [Operator Check 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0) · [Meet another operator](MEET.md)

A relay config points to a specific copy of `pilot/worker.mjs`. Running Wrangler from another directory can still bundle the old program. Check the configuration **before** provisioning or updating a relay. You need Node.js 22.13+ with SQLite. Review the release ZIP digest first. Use your own private computer. Keep operator files outside the extracted program.

## 1. Check without connecting

Use a new profile only for a new dedicated trial relay. Skip the first command when returning. Run from the extracted folder. Replace `../operator` with your own profile directory.

~~~sh
node pilot/cli.mjs init ../operator cedar
node relay.mjs check ../operator
~~~

The second command compares 15 runtime files, validates the generated public settings, checks your local key against your operator identity and checks any saved relay pin. The local signature stays in the process. No network requests. No writes. Use a local volume with hard links and private permissions.

| Result | Next action |
| --- | --- |
| Exit 0, current config | Check the cloud account. Try a local build of the named configuration. |
| Exit 2, old program path | Do not deploy that file. Follow the next step. |
| Exit 1, unconfirmed | Check the original files and identity. Keep the working installation. Never copy an operator key to a public issue. |

## 2. Link the existing profile to this installation

Only when the original `wrangler.json` points elsewhere, choose a fresh label and run the following. A label is 1–24 lowercase letters, digits or hyphens and starts with a letter.

~~~sh
node relay.mjs relink ../operator release2
node relay.mjs check ../operator release2
wrangler deploy --dry-run --config ../operator/wrangler.relay-release2.json
~~~

This writes **one new file**, `wrangler.relay-release2.json`. Only the program path changes. It never opens the old path, overwrites a file, alters a key or deploys to the cloud. Keep the old configuration to use the earlier installation. Each label always refers to the original profile. For a later move choose a different label. No new approval, extended time window or restored access follows from a move. Stop on any extra binding or unrecognized setting. Custom deployments and project-only peer bindings require separate review.

For an unchanged profile use `wrangler deploy --dry-run --config ../operator/wrangler.json`. Run Wrangler only on a trusted installation in an environment you control. The check covers the configuration you specify. It does not inspect your cloud account, other Wrangler inputs or a running deployment. If you choose to deploy, confirm your account, scope and costs in [the provisioning guide](README.md#provision-a-dedicated-relay) and use the **same file** in the deployment command.

## 3. Check your own deployed origin

Only for your own relay. Replace OWN_ORIGIN with the exact HTTPS root from your account. No trailing slash.

~~~sh
node relay.mjs online ../operator OWN_ORIGIN --own
~~~

This performs one signed-card lookup with a 12-second limit. It sends no operator proof and follows no redirects. It requires the exact local script, HTTPS origin, operator, signature and a timestamp within 45 seconds. An existing relay pin must match. A first observation does not save a pin. A successful check cannot attest the running version or establish independent ownership. The first explicit offer can pin the verified relay. The [two-operator steps](MEET.md) require separate agreement. Stop on any discrepancy.

## 中文步骤

**更换安装目录后，旧配置仍可能引用原程序。** 请先核对发行包的 SHA-256，在支持硬链接的本机私有目录解压。运行环境需要带 SQLite 的 Node.js 22.13 以上版本。运营者目录建议保留在软件目录外。

1. 只在新建专用试验节点时运行 `node pilot/cli.mjs init ../operator cedar`。已有节点请保留原身份，跳过初始化。把命令中的 ../operator 换成原目录。
2. 运行 `node relay.mjs check ../operator --zh`。程序离线核对 15 个文件、本机密钥与公开身份、已有节点记录和原始配置。退出码 0 表示配置引用当前程序。退出码 1 表示尚未通过，请保留原件。退出码 2 表示指向另一份程序，先暂停部署。
3. 仅当原程序位置已变化，运行 `node relay.mjs relink ../operator release2 --zh` 另存新配置。再运行 `node relay.mjs check ../operator release2 --zh`。下次换目录时使用新标签。旧配置、密钥和原轮次资料保持不动。额外绑定、身份变化、同名输出都会使操作停止。
4. 用 `wrangler deploy --dry-run --config ../operator/wrangler.relay-release2.json` 试构建。未换目录时用 ../operator/wrangler.json。检查结果只覆盖指定配置。请自行核实云账号、其他构建输入、范围和费用。需要部署时按[节点说明](README.md#provision-a-dedicated-relay)使用同一个配置文件。
5. 只检查自己管理的节点。运行 `node relay.mjs online ../operator OWN_ORIGIN --own --zh`，把 OWN_ORIGIN 换成自己的 HTTPS 根地址，末尾不加斜线。仅查询一次签名卡，最长 12 秒，要求时钟相差不超过 45 秒。已有固定身份须与回包一致。首次读取不固定身份。程序不会创建预约、发起任务或增加权限。线上版本和运营权仍需另行确认。

加 `--json` 可读取结构化结果。本工具使用专用双节点试验的标准配置。双方确认身份、时段和停止条件后，才进入[双节点联调](MEET.md#中文步骤)。
