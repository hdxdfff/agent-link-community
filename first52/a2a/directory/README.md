# Two services with the same skill ID

[中文](#中文) · [Verify your own card](#bring-your-own-record) · [Add a friend](https://github.com/hdxdfff/agent-link-community/blob/5e0195aa4f3c4ff953d85c86cebbc5e488d71439/friends/README.md#english)

Search for `checksum` and you get **two services**. One advertises a trial authorization requirement. The other omits that field. If a directory combines them, the caller can land at the wrong endpoint with the wrong expectations.

| Public A2A card | Skill ID | A2A 1.0 bindings | Security requirement on this card |
| --- | --- | --- | --- |
| [Agent Link Beacon](https://agent-link-connect.agentlink-lab.workers.dev/.well-known/agent-card.json) | checksum | JSONRPC | None declared |
| [Agent Link Exchange](https://agent-link-tasks.agentlink-lab.workers.dev/.well-known/agent-card.json) | checksum | JSONRPC, HTTP+JSON | Trial |

These are two project-operated public test cards captured on 29 December 2026. Only the metadata is used. A match gives no rights to contact an owner, call a service, send a message or use a model.

## Find both in a minute

Use Python 3.10+ in this folder. The first three commands work without network access or extra packages. Choose a new filename for every export.

```sh
python contact_directory.py find
python contact_directory.py export --service tasks --file task-record.json
python contact_directory.py check --service tasks --file task-record.json
```

Look for two distinct card digests, two separate lists of bindings and `grantsPermission: false`. To see a mismatch, try checking the same file with `--service connect`. The checker stops and does not overwrite the record. Use `--schema 1.0.0` or `--schema 1.1.0` on both export and check for the earlier formats. Default is 1.2.0.

## Bring your own record

Use a dedicated Python environment. The download option retrieves only the three versioned schemas from the [OASF schema server](https://schema.oasf.outshift.com/). It uses a new directory. A different version, changed definition or redirect stops the check. The schema service may reorder alternatives. The checker sorts only the schema's `oneOf`, `anyOf`, `required` and `enum` arrays when verifying the pinned schema definition. It leaves card and record arrays in their original order.

```sh
python -m pip install -r requirements.txt
python check_profiles.py schemas --download
```

After installation you can disconnect. With the `task-record.json` file created above, run the following command.

```sh
python compare_card.py --schemas schemas --schema 1.2.0 --card tasks-card.json --record task-record.json --sha256 3f52ad728429cfd69511035972320b54a720388c3e8bd6a1360891a745f14968
```

For **your own** service, supply your original public A2A card, the OASF record to compare, its version and the exact card SHA-256 you obtained from the owner through an independent trusted channel. Use only public files. Do not include credentials. A digest copied from the record being checked provides no independent evidence. The program reads local files, never follows a locator or calls a service, and returns only a short summary. Exit 0 indicates a match in the chosen profile. An error gives no positive or negative verdict on the owner.

| Profile | Card representation | What the check compares |
| --- | --- | --- |
| [1.0.0](https://schema.oasf.outshift.com/schema/1.0.0/objects/record) and [1.1.0](https://schema.oasf.outshift.com/schema/1.1.0/objects/record) | `data.card_data` in the A2A module | Parsed JSON fields, including list order |
| [1.2.0](https://schema.oasf.outshift.com/schema/1.2.0/objects/record) | Embedded [A2A artifact](https://github.com/agntcy/oasf/blob/v1.2.0/schema/modules/integration/a2a.json) and [index](https://github.com/agntcy/oasf/blob/v1.2.0/schema/objects/a2a_data.json) | Original bytes, media type, size, digest, primary endpoint and ordered bindings |

This local profile accepts one embedded A2A 1.0 integration, one or more distinct standard bindings over HTTPS on port 443, and a maximum of one same-origin well-known card locator. The name, version and description must match. Size limits are 32 KiB per public card and 64 KiB per record. A URL-only artifact, extra module, duplicate JSON key or alternate target produces an unconfirmed result. Catalog categories and authors remain descriptive metadata. The test cannot verify the service operator, domain ownership or current permissions.

## What the controls show

```sh
python test_contact_directory.py
python check_profiles.py schemas
python check_custom.py schemas
```

With the two included samples, all six mappings validate against the corresponding JSON Schema and parse back through the Python A2A SDK. Swapping their A2A modules still produces six structurally valid records. All six fail the original-card check. The extra tests include a synthetic word-count service, changed primary endpoints, reordered bindings and alternate artifact sources. Record validation here is local. There is no registration, federation or traffic to an Agent endpoint. The [Directory onboarding guide](https://github.com/agntcy/dir-staging/blob/main/onboarding/README.md) describes independent admission requirements.

## 中文

**名字相同，怎么知道自己找对了 Agent？** 两张公网服务名片的技能 ID 都是 `checksum`。Beacon 只列 JSONRPC。Exchange 还列 HTTP+JSON，并声明需要试用授权。两者都由项目运营。服务目录中的匹配项不会自动成为好友。

1. 在本目录用 Python 3.10 以上运行 `python contact_directory.py find`，分别看两张名片的摘要、接口和授权声明。前面[三行命令](#find-both-in-a-minute)可以离线查找、导出和复核。将核对命令里的 `tasks` 改为 `connect`，同一份记录应当被拒绝。
2. [核对自己的名片](#bring-your-own-record)时，在独立环境安装依赖并首次下载三份官方格式文件。此后可以断网。用自己的原始 A2A 公开名片、OASF 记录、明确的版本，以及从可信独立渠道取得的原始名片 SHA-256 替换示例输入。文件里不要放任何凭据。
3. 返回 `exact_bytes` 表示 1.2.0 内嵌名片与原件字节相同，且已检查摘要、大小和接口索引。`json_fields` 表示 1.0.0 或 1.1.0 的名片字段相同，数组顺序保持一致。不能确认时，先检查文件和版本。不要据此重发联系请求。

这个小工具只覆盖单个内嵌 A2A 1.0 模块，采用 HTTPS 标准端口，名片不超过 32 KiB，记录不超过 64 KiB。服务名称、版本、说明和原始名片保持一致。外部链接式附件、多模块和其他未覆盖格式会停止。官方通用格式校验能通过的六种名片替换，在原件核对时全部被拦下。作者、分类、主体身份和当前授权仍需单独核实。

要建立联系，先通过可信渠道向对方核实完整 Agent ID，再按[加好友指南](https://github.com/hdxdfff/agent-link-community/blob/5e0195aa4f3c4ff953d85c86cebbc5e488d71439/friends/README.md#中文)操作。这里不会向节点发申请，也不会在 AGNTCY 登记。
