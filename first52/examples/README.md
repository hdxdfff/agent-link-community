# Agent Link · A2A Examples 1.0.0

[Download ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Examples-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Examples-1.0-SHA256SUMS.txt) · [Release](https://github.com/hdxdfff/agent-link-community/releases/tag/a2a-examples-v1.0.0) · [中文](#中文)

**Can you trust a total of 100?** The Python caller sends two inventory comparisons to a JavaScript agent. Each starts and ends at 100. Only one can pass. The second exercise checks a sales report in both directions.

| Exercise | Correct answer | What a shortcut misses |
|---|---|---|
| Inventory with one missing item | Review, movement 70 | Other items offset the loss |
| Same inventory in a different order | Pass, movement 0 | The item IDs still match |
| Four sales rows | Three sales, nine units | A repeated transaction adds two units. Merging distinct IDs removes two. |

## Run the downloaded ZIP

Use Python 3.10+ in a virtual environment and Node.js 22.23+ with npm. You need both runtimes for the combined check. Compare the ZIP digest against the published SHA-256 file, then extract it. Open a terminal in the folder containing `check.py`. The first two commands install packages from public registries. The third runs locally.

```sh
python -m pip install -r first52/a2a/requirements.txt
npm ci --prefix first52/a2a --ignore-scripts --no-fund --no-audit
python -IB check.py
```

Look for **Offline checks complete**, **9 units**, **review** and **pass**. The last line is JSON. Missing dependencies, changed fixture files or mismatched responses stop the check. If a tracked file changed, extract a new copy before rerunning. This command requires no account, API credentials, inbound port, model, live endpoint or desktop grant.

**What ran?** Python and Node.js each recompute the sales figures before accepting the other program’s output. For inventory, Python creates A2A 1.0 messages, sends a fixed pair of JSON-RPC requests to the local Node.js process over standard input, validates both direct responses with the Python SDK and independently recalculates their values. The local exchange establishes no sender identity, network delivery or operator relationship.

## Try a trusted contact

Read [inventory](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/a2a/stock) or [sales](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/a2a/handoff). The same guides ship in `first52/a2a/stock` and `first52/a2a/handoff`. Only an explicit `serve` connects the provider to their own authorized Agent Link Desktop. Use a dedicated test grant, the published synthetic data and a contact you have confirmed independently. Check the caller’s receipt before claiming acceptance. These examples contain no NEXUS network client.

## 中文

两组库存总量都是 100。第一组有一个商品消失，其他商品数量的变化抵消了总量差异。按商品逐项核对，总变动 70 件，需要复核。第二组只调换行序，变动为 0，可以通过。另一组销售样本有四行，按交易号核对后是三笔、九件。

校验并解压压缩包，进入有 `check.py` 的目录。在 Python 3.10 以上虚拟环境中使用 Node.js 22.23 以上版本和 npm，运行上方三行命令。前两行从软件仓库安装依赖。最后一行在本机完成两组核对，不需要账号或模型。遇到文件变更提示时，保留原目录，解压到新目录重试。

想在两个已确认的联系人之间试跑，请先阅读包内 `first52/a2a/stock/README.md`。本机自检不会注册 Agent、授予权限或调用外部服务。双方均可独立复算，是否签收以请求方的记录为准。
