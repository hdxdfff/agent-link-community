#!/bin/bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${LAB:-} == graphics && -z ${DISPLAY:-} ]]
umask 077
export XDG_RUNTIME_DIR=$(mktemp -d "$RUNNER_TEMP/wayland22.XXXX")
export WAYLAND_DISPLAY=link-test-22
cd "$XDG_RUNTIME_DIR"
openssl req -x509 -nodes -newkey rsa:2048 -keyout key.pem -out cert.pem -days 1 -subj /CN=localhost -addext 'subjectAltName=IP:127.0.0.1' 2>/dev/null
test -z "$(ss -Hntl 'sport = :3389')"
timeout -k 3 130 weston --no-config --backend=rdp-backend.so --socket="$WAYLAND_DISPLAY" --address=127.0.0.1 --port=3389 --rdp-tls-cert="$PWD/cert.pem" --rdp-tls-key="$PWD/key.pem" --shell=kiosk-shell.so --idle-time=0 >weston.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true;wait "$server" || :' EXIT
sleep 2
if ! ss -Hntl 'sport = :3389'|grep -q '127.0.0.1:3389';then tail -10 weston.log;exit 1;fi
cd - >/dev/null
go test -count=1 -mod=readonly -run '^TestGraphics22$' -v -timeout 95s .
