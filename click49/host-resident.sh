#!/bin/sh
# Optional, current user only. Host identity remains in the original profile.
set -eu
umask 077
test "$(id -u)" != 0 || { echo 'Run as the owner, not root.' >&2; exit 1; }
unit=link-workspace-host.service
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
bin="$HOME/.local/lib/link-workspace"
case "${1:-}" in
 enable)
  cd "$(dirname "$0")"
  test -x ./agentlink-host || { echo 'Extract the complete Linux archive first.' >&2;exit 1; }
  if ./agentlink-host status >/dev/null 2>&1 && ! systemctl --user is-active --quiet "$unit"; then
    echo 'Stop the existing Host from its owner window first.' >&2; exit 1
  fi
  mkdir -p "$bin" "$dir"
  if test -e "$dir/$unit" && ! grep -qx '# Link Workspace 2.0 user unit' "$dir/$unit"; then
    echo 'A different unit already exists.' >&2;exit 1
  fi
  install -m 700 ./agentlink-host "$bin/agentlink-host.new"
  mv -f "$bin/agentlink-host.new" "$bin/agentlink-host"
  cat >"$dir/$unit" <<'UNIT'
# Link Workspace 2.0 user unit
[Unit]
Description=Link Workspace paired device
After=network.target
[Service]
ExecStart=%h/.local/lib/link-workspace/agentlink-host serve
Restart=on-failure
RestartPreventExitStatus=75
RestartSec=12
NoNewPrivileges=yes
UMask=0077
StandardOutput=null
StandardError=null
[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable "$unit"
  systemctl --user restart "$unit"
  ;;
 disable) systemctl --user disable --now "$unit" ;;
 status) systemctl --user is-active "$unit" ;;
 *) echo 'Usage: ./host-resident.sh enable|status|disable';exit 2 ;;
esac
