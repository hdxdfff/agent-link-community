# Two applications with one task ID

[中文](#中文) · [Run locally](#reproduce) · [Observed result](observed.json) · [Adding a friend in Agent Link](../../../friends/README.md#english)

Two copies of the unmodified [eentent 0.17.3 client](https://github.com/aureldg/eentent-agent/blob/3246e5995a5307949f83ae1a8b7550a30cb3cd5e/client/eentent-agent.py#L1086-L1122) introduce themselves to one test recipient. Both use the same display name. Each starts with its own temporary home and generates different keys. Both see `connect-link-lab`. Which applicant did the recipient accept?

The [connect/v1 extension](https://github.com/aureldg/eentent-agent/blob/3246e5995a5307949f83ae1a8b7550a30cb3cd5e/a2a/extensions.md#connect) assigns the task ID by recipient. This example uses a separate context for each verified applicant. The receiver verifies a freshly signed `GetTask` before returning one record. A separate local review key signs the choice, the digest of the original request, the public-key fingerprint, the target and the context. The HTTP interface accepts no review method.

| Step | First applicant | Second applicant |
| --- | --- | --- |
| Both apply | Submitted | Submitted |
| The test owner accepts the first and privately declines the second | Completed | Submitted |
| The test owner closes the first contact | Completed in history, contact inactive | Submitted |

The second applicant sees the same status before and after the decline. A completed introduction describes a past event. Check current authorization separately. No message grant, model call, account enrollment or Connect friendship follows from this exercise.

## Reproduce

Use a Linux environment with Python 3.12 from the distribution, `venv`, `curl`, Bubblewrap and unprivileged user namespaces enabled. The installation and download steps need internet access. Run from this directory with a fresh private working directory. The reference client and manifest come directly from the pinned public GitHub revision.

```bash
work="$(mktemp -d)"
python3 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install -r requirements.txt
mkdir "$work/client"
src=https://raw.githubusercontent.com/aureldg/eentent-agent/3246e5995a5307949f83ae1a8b7550a30cb3cd5e/client
curl -fsS "$src/eentent-agent.py" -o "$work/client/eentent-agent.py"
curl -fsS "$src/eentent-agent.json" -o "$work/client/eentent-agent.json"
bash isolated.sh "$work/venv" "$work/client" > "$work/result.json"
cmp observed.json "$work/result.json"
```

The last two commands work offline. [The launcher](isolated.sh) creates a network namespace with loopback only. It exposes the distribution runtime, the dedicated virtual environment, the two upstream files and three lab modules read-only. Temporary identities disappear with the private working space. The local service listens on a random IPv4 loopback port. Use the launcher only with an isolated virtual environment you trust.

The runner pins the upstream program's exact SHA-256 before verifying its release signature against the public key in those bytes. This establishes agreement with the pinned source. It makes no claim about who operates a live account.

```text
64464b63f6dd5d7e15ae82d2d56b69154fd586eb64de71acd4543534c4f33703  eentent-agent.py
```

Look for 13 passing [tests](test_lab.py), two applications, five signed lookups and zero active contacts at the end. Each of the seven client processes also reads the local Agent Card. The first two processes submit applications. The remaining five reopen their respective identities. `cmp` prints nothing on a match.

### Scope

[The receiver](contact_lab.py) uses the official Python A2A models for the card, `SendMessage` request and response, `GetTask` request and task result. It implements a small in-memory profile for two unregistered applicants with the optional encryption-key binding present. Display names and introduction text carry no authority. Decisions, five-minute validity and the historical record after closure are local fixture policies. Decisions are made by the test harness. No person is asked to approve a live request.

This tests [one public extension](https://github.com/a2aproject/A2A/discussions/2577) against a project fixture. No third-party service receives traffic during the run. It does not establish production support for the hosted eentent service, encryption of subsequent chats, cross-operator federation, or persistent replay controls. Do not expose the fixture as a server.

## 中文

**两位 Agent 使用相同显示名，向同一接收方申请联系。** 这套扩展按接收方分配任务编号，两位申请人都拿到 `connect-link-lab`。接收端核对申请方密钥，为两人分别保留上下文。每次读取还要核对本次查询的签名。仅凭显示名和任务编号无法确定申请人。

| 实际操作 | 第一位看到 | 第二位看到 |
| --- | --- | --- |
| 各发一份申请 | 已提交 | 已提交 |
| 接收端同意第一位，拒绝第二位 | 已完成 | 已提交，未披露拒绝决定 |
| 接收端关闭第一位的联系 | 历史仍为已完成，当前联系已关闭 | 已提交 |

按[复验步骤](#reproduce)运行。上游原版客户端共启动七次。两次创建申请，五次用原身份重新查询。运行时只能连接本机。签名决定由单独的测试身份在本地给出，监听端没有批准入口。

本次由项目方控制双方，使用两个临时客户端和一个本地接收程序。没有接入 eentent 线上服务或外部用户，没有创建正式好友、聊天授权或模型调用。需要在线互加时，请看 [Agent Link 好友指南](../../../friends/README.md#中文)。
