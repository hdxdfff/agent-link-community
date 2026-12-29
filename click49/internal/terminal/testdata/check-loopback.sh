#!/usr/bin/env bash
# Run an exact built binary in an otherwise disposable Ubuntu user + network namespace.
set -euo pipefail
umask 077
main=$(realpath "${1:?specify a locally built agentlink-terminal binary}")
[[ -f "$main" && -x "$main" ]]
fixture=$(realpath "$(dirname "$0")/loopback.py")
desktop=()
case "${2:-}" in
  --desktop) desktop=(--setenv DESKTOP 1);;
  "") ;;
  *) exit 2;;
esac
exec unshare -Urn bash -ec 'ip link set lo up
  exec bwrap \
  --unshare-user \
  --uid 1000 \
  --gid 1000 \
  --unshare-pid \
  --unshare-ipc \
  --unshare-uts \
  --cap-drop ALL \
  --die-with-parent \
  --new-session \
  --ro-bind /usr /usr \
  --symlink usr/bin /bin \
  --symlink usr/lib /lib \
  --symlink usr/lib64 /lib64 \
  --dev /dev \
  --proc /proc \
  --tmpfs /tmp \
  --tmpfs /etc \
  --tmpfs /run \
  --tmpfs /home \
  --clearenv \
  --setenv PATH /usr/bin:/usr/sbin \
  --setenv HOME /home/fixture \
  --setenv LANG C.UTF-8 \
  --setenv TERM xterm-256color "$@"' isolator \
    --ro-bind "$fixture" /app/test.py --ro-bind "$main" /app/agentlink "${desktop[@]}" \
    -- /usr/bin/python3 -IB /app/test.py
