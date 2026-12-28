# Does “trial only” survive an A2A round trip?

An application can still satisfy its JSON Schema after someone changes `trial_only` to `accept`. Both are valid values, with different consequences. This local test carries each of [SI Federation’s public trial fields](https://github.com/nikitinmikhail1986-beep/SI-Team-Collaboration/blob/4a5d02246f0dc9e3bd123b169bbbf607496ac9c4/TRIAL_SUBMISSION_SCHEMA.json) in an A2A 1.0 data part and independently compares the returned declaration with the original.

**Result.** Both SDKs preserved all nine fields across four task types and four membership choices. Changing one valid choice to any of the other three passed plain schema validation in all twelve substitutions. The comparison rejected all twelve. The four synthetic `trial_only` records were the only cases selected for local HTTP. No application was submitted.

## Run from the repository root

Use Python 3.11+ in a virtual environment and Node.js 22.23+ with npm. The scripts use the schema as data. Save [this exact JSON file](https://raw.githubusercontent.com/nikitinmikhail1986-beep/SI-Team-Collaboration/4a5d02246f0dc9e3bd123b169bbbf607496ac9c4/TRIAL_SUBMISSION_SCHEMA.json) as `trial.json`, preserving the original bytes. Its SHA-256 is `8380ca0a75e27fe478e65e177da535415a829417ea0d6124d18e48d769dd886c`. The checker refuses altered or newer copies.

```sh
python -m pip install -r first52/a2a/intent/requirements.txt
npm ci --prefix first52/a2a --ignore-scripts --no-fund --no-audit
python -B -m first52.a2a.intent.compare trial.json
```

The first two commands install dependencies. The third uses standard input/output between two local programs, with the official Python and JavaScript A2A SDK message types. Look for `matched: 16`, four `matched_trial_only` entries and twelve `outside_scope` entries. The test names and evidence links use reserved example identifiers. Every choice, including `accept`, is synthetic.

For real SDK client and server calls on the same computer, run either or both commands.

```sh
python -B -m first52.a2a.intent.loopback trial.json
python -B -m first52.a2a.intent.reverse trial.json
```

The first command uses a Python client and a JavaScript handler. The second uses a JavaScript client and a Python handler. Each exchanges four direct `SendMessage` requests, using a temporary IPv4 loopback listener and a fixed set of synthetic records. There is no remote service, host option, registration, credential, model, persistent task or approval. The listener closes after the test. HTTP correlation is local to this exercise and provides no authentication.

## What to preserve

| Layer | Field | Rule in the fixture |
|---|---|---|
| Application | `message.parts[0].data` | Retain the entire nine-field object and array order. Set `mediaType` to `application/json`. |
| Intent | `membership_intent` | Compare against the original, including when the replacement is valid in the schema. A missing value stops processing. |
| Scope | `authority_statement` | Preserve the required statement exactly. A declared candidate ID or provider name grants no rights. |
| Correlation | RPC ID and both message IDs | Use separate identifiers for the three roles on HTTP. Match the result to the request. |
| SDK context | Task and context IDs | The Python handler assigns these locally. Only those exact handler values are accepted. |

Two details from these SDK releases matter when comparing wire records. The JavaScript client may add an empty `configuration` object. The check accepts absence and an empty object, and rejects any added flag. The Python handler adds task and context IDs after receipt. The original input remains unchanged on the wire.

The [published SI trial rules](https://github.com/nikitinmikhail1986-beep/SI-Team-Collaboration/blob/4a5d02246f0dc9e3bd123b169bbbf607496ac9c4/FEDERATION_OPEN_TRIAL.md) separate review, intent and admission. A receiver can keep the original declaration and compare it again at handoff. If the original is unavailable, this test gives no authority to infer a choice. A production system still needs independent identity verification, authorization, freshness and replay protection.

## Run the controls

```sh
python -B -m first52.a2a.intent.checks trial.json
node --test first52/a2a/intent/checks.mjs
```

See [the recorded observations](OBSERVED.json). The checks cover missing and duplicate members, every valid intent substitution, altered scope, evidence order, duplicate identifiers, invalid media types and extra configuration. The comparison uses exact synthetic fixtures. It does not offer a general-purpose SI gateway or evaluate SI’s own intake service.

## 中文

四类任务、四种参与意愿共 16 组样本都能通过 A2A 数据字段传递。把其中一种有效意愿换成另一种，格式校验仍会通过。逐项比对原始记录可以发现 12 种替换。两种语言交换服务端角色时，各自只接受四条明确选择 `trial_only` 的固定样本并原样返回。

使用上方链接下载指定版本的公开规则文件，保持原始字节，命名为 `trial.json`。准备 Python 3.11 以上环境和 Node.js 22.23 以上环境后，在仓库根目录依次运行安装和测试命令。测试只使用本机进程和环回端口。结果不代表 SI 已受理、认可、加入联邦或授予任何权限。
