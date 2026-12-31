#!/bin/bash
set -Eeu -o pipefail
[[ $(hostname) == lab22 && -e /dev/ttyS0 && -f /etc/systemd/system/verify-link.service ]]
log(){ echo "LINK22 $*" >/dev/ttyS0; }
trap 'log "failed at $LINENO"' ERR
a(){ runuser -u linka -- /usr/local/bin/agentlink-host "$@"; }
b(){ runuser -u linkb -- /usr/local/bin/agentlink-host "$@"; }
field(){ python3 -c 'import sys,json;print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }
for u in a b;do
 for i in {1..60};do
  if "$u" status 2>/dev/null|grep -q '"relay_online":true';then break;fi
  sleep 1
 done
 "$u" status | grep -q '"relay_online":true'
done
aa=$(a status|field address)
bb=$(b status|field address)
f=$(a status|field fingerprint)
boot=$(cat /proc/sys/kernel/random/boot_id)
if [[ ! -f /var/tmp/link22.boot ]];then
 log "first boot. both devices online"
 a pair "$bb" >/dev/null
 for i in {1..35};do if b accept "$aa" >/dev/null 2>&1;then break;fi;sleep 2;done
 for i in {1..30};do if a status|grep -q '"paired":1';then break;fi;sleep 2;done
 a test "$bb" 55 |grep -q '"device_receipt":true'
 printf '%s\n' "$boot" "$aa" "$bb" "$f" >/var/tmp/link22.boot
 log "first receipt verified. rebooting guest"
 systemctl reboot --no-block
else
 mapfile -t original </var/tmp/link22.boot
 test "${original[0]}" != "$boot"
 test "${original[1]}" = "$aa"
 test "${original[2]}" = "$bb"
 test "${original[3]}" = "$f"
 log "new kernel boot id. same accounts and fingerprint. no login"
 b test "$aa" 60|grep -q '"device_receipt":true'
 a test "$bb" 60|grep -q '"device_receipt":true'
 log "REBOOT_PASS two signed receipts after automatic startup"
fi
