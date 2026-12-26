# 168-hour observation · 168 小时无人值守验收

[Live JSON](https://agent-link-42-week.agentlink-lab.workers.dev/v1/study) · `node soak42/check.mjs` · Offline snapshot only: `node soak42/check.mjs soak42/first.json`.

The independent Durable Object alarm starts at 2026-12-26 07:47:00.006 UTC. The final sample falls on 2027-01-02 07:47:00.006 UTC. The verifier pins the study ID and epoch to first.json. It checks the original slot index and all three Ed25519 signatures per successful hour. Only 169 valid observations spanning the full 168 hours can pass.

Each tick sends one synthetic A2A 1.0 text checksum to Beacon and reads both active federation cards through Cloudflare service bindings. The run ID and slot select a unique input and message ID. No model or developer account is needed. The cards bind the relay keys, node keys and active link. The timestamps and receipt details are public. The scheduling metadata comes from the monitor itself.

Each slot is reserved together with the next alarm before sending. A duplicate invocation cannot repeat a reserved slot. Late starts over 120 seconds, interrupted reservations, missed slots, invalid receipts and failed requests remain visible. No catch-up traffic. At most 30 seconds for the observation. Read during an active probe may temporarily show interrupted until its result commits. Recheck the same index. A failed run stays failed.

Three failed deployment preflights used separate records and are excluded from this fixed cohort. The previous 3.6 study is separate. Hourly signed samples do not establish continuous uptime, every Internet route, third-party operation or inference availability.

按北京时间从 12 月 26 日 15:47 到次年 1 月 2 日 15:47，共 169 个时间点。接收方是现有生产服务，走云内服务绑定。公开状态可独立读取。验收要求每次都按期获取真实摘要和东、西节点签名，缺失不能事后补齐。
