#!/bin/bash
# Explicit opt-in. Run as the already paired, ordinary device owner.
set -eu
cd "$(dirname "$0")"
user=$(id -un)
[[ $UID -ge 1000 && $user =~ ^[a-z_][a-z0-9_-]*$ ]] || exit 2
unit="link-workspace@$user.service"
case "${1:-status}" in
 status) systemctl status "$unit" --no-pager ;;
 disable) sudo systemctl disable --now "$unit" ;;
 enable)
  [[ -z ${AGENT_LINK_HOST_HOME:-} && ${XDG_CONFIG_HOME:-"$HOME/.config"} == "$HOME/.config" && -f "$HOME/.config/AgentLinkHost/identity.bin" ]] || { echo 'Pair in the standard profile first.';exit 1; }
  if systemctl --user is-enabled --quiet link-workspace-host.service 2>/dev/null || ./agentlink-host status >/dev/null 2>&1;then
   echo 'Please disable the user service and stop the Host first.';exit 1
  fi
  for item in /usr/local/bin/link-workspace-host /etc/systemd/system/link-workspace@.service;do
   if [[ -e $item ]];then
    source=link-workspace@.service
    if [[ $item == /usr/local/bin/* ]];then source=agentlink-host;fi
    cmp -s "$source" "$item" || { echo "Existing installation differs: $item. Ask the administrator to review it.";exit 1; }
   fi
  done
  sudo install -o root -g root -m 0755 agentlink-host /usr/local/bin/link-workspace-host
  sudo install -o root -g root -m 0644 link-workspace@.service /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now "$unit"
  systemctl is-active "$unit"
  ;;
 *) echo 'Usage: bash host-system21.sh enable|disable|status';exit 2;;
esac
