#!/bin/bash
set -euo pipefail
[[ $GITHUB_ACTIONS == true && $RUNNER_OS == Linux && $AL_TEST_SIDE == ubuntu && -z ${DISPLAY:-} ]]
umask 077
sudo timeout 120 apt-get -o Acquire::Retries=1 update -qq
sudo timeout 360 apt-get -o Acquire::Retries=2 -o Acquire::http::Timeout=25 install --no-install-recommends -qy weston python3-gi gir1.2-gtk-3.0
app=$PWD/lab22/paint.py
mkdir "$AL_TEST_HOME/isolated-rdp"
cd "$AL_TEST_HOME/isolated-rdp"
export XDG_RUNTIME_DIR=$PWD WAYLAND_DISPLAY=isolated23
openssl req -x509 -nodes -newkey rsa:2048 -keyout key.pem -out cert.pem -days 1 -subj /CN=127.0.0.1 -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' -addext 'subjectAltName=IP:127.0.0.1,DNS:127.0.0.1' 2>/dev/null
test -z "$(ss -Hntl 'sport = :3389')"
timeout 4900 weston --no-config --backend=rdp-backend.so --socket="$WAYLAND_DISPLAY" --address=127.0.0.1 --port=3389 --rdp-tls-cert="$PWD/cert.pem" --rdp-tls-key="$PWD/key.pem" --shell=kiosk-shell.so --idle-time=0 </dev/null >weston.log 2>&1 &
sleep 2
ss -Hntl 'sport = :3389'|grep -q '127.0.0.1:3389'
( for i in {1..450};do if grep -qiE "matching model|activated|client.*connected|peer.*connected|new.*seat|rdp_peer_activate" weston.log; then break; fi; sleep 1;done
GDK_BACKEND=wayland timeout 4300 /usr/bin/python3 "$app" ) </dev/null >paint.log 2>&1 &

# The synthetic compositor gives each RDP client a separate seat. A new
# foreground test window connects after the second keyboard is registered.
# Keep the first GTK process and compositor alive throughout the exercise.
(
 for i in {1..480};do
  if [[ $(grep -c "matching model" weston.log || true) -ge 2 ]];then
   AL_SECOND_WINDOW26=1 GDK_BACKEND=wayland timeout 4300 /usr/bin/python3 "$app"
   exit
  fi
  sleep 1
 done
) </dev/null >second.log 2>&1 &
