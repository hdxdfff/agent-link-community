#!/bin/sh
set -eu
base=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
umask 077
"$base/agentlink-host" open && exit 0
code=$?
if [ "$code" = 75 ]; then
  note='主机地址登记已限流。请稍后用同一配置重试。同一网络出口 24 小时最多登记 8 台新设备。请保留现有身份文件。'
  echo "$note" >&2
  if command -v zenity >/dev/null 2>&1; then
    zenity --warning --title='Agent Link Host' --text="$note" || true
  elif command -v notify-send >/dev/null 2>&1; then
    notify-send 'Agent Link Host' "$note" || true
  fi
fi
exit "$code"
