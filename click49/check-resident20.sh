#!/bin/bash
# Manually dispatched disposable CI only. Do not touch the user's installed service.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux ]]
umask 077
export AGENT_LINK_HOST_HOME
AGENT_LINK_HOST_HOME=$(mktemp -d "$RUNNER_TEMP/isolated.XXXXXX")
go build -mod=readonly -o "$RUNNER_TEMP/agentlink-host" .
bin="$RUNNER_TEMP/agentlink-host"
unit="link20-check-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.service"
if ! systemctl --user show-environment >/dev/null 2>&1;then
 echo 'User manager unavailable'
 exit 1
fi
trap 'systemctl --user stop "$unit" >/dev/null 2>&1 || true' EXIT
systemd-run --user --quiet --unit="$unit" --collect --setenv="AGENT_LINK_HOST_HOME=$AGENT_LINK_HOST_HOME" \
 --property=NoNewPrivileges=yes --property=Restart=on-failure --property=RestartPreventExitStatus=75 --property=RestartSec=12 \
 --property=UMask=0077 --property=StandardOutput=null --property=StandardError=null "$bin" serve
ready(){
 for i in {1..45}; do
  if "$bin" status >/dev/null 2>&1; then return; fi
  sleep 1
 done
 exit 1
}
ready
before=$("$bin" status |jq -ce "[.address,.fingerprint]|select(all(.[]; type==\"string\" and length > 0))" |sha256sum)
pid=$(systemctl --user show "$unit" -p MainPID --value)
test "$pid" -gt 1
systemctl --user kill --kill-whom=main --signal=KILL "$unit"
sleep 3
ready
test "$pid" != "$(systemctl --user show "$unit" -p MainPID --value)"
test "$before" = "$("$bin" status |jq -ce "[.address,.fingerprint]|select(all(.[]; type==\"string\" and length > 0))" |sha256sum)"
echo 'LINK20 new PID, same address after unplanned interruption'
"$bin" stop >/dev/null
sleep 14
if "$bin" status >/dev/null 2>&1;then exit 1;fi
echo 'LINK20 intentional stop honored after restart interval'
