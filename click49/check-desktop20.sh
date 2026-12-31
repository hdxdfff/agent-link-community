#!/bin/bash
# Disposable CI only. No session manager, login, public listener or system install.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux && ${AL_TEST_SIDE:-} == ubuntu ]]
umask 077
cd "$AL_TEST_HOME"
test -z "$(ss -Hntl 'sport = :3389')"
mkdir isolated-rdp
cd isolated-rdp
curl --max-time 45 --retry 2 -fsS https://archive.ubuntu.com/ubuntu/pool/universe/x/xrdp/xrdp_0.9.24-4ubuntu0.1_amd64.deb -o server.deb
echo '154f27cdb75be34831455407c58c4b357c268571c2be0df83d7b7dd127a92f54  server.deb' |sha256sum -c -
dpkg-deb -x server.deb .
export LD_LIBRARY_PATH="$PWD/usr/lib/x86_64-linux-gnu/xrdp"
openssl req -x509 -nodes -newkey rsa:2048 -keyout key.pem -out cert.pem -days 1 -subj /CN=localhost -addext 'subjectAltName=IP:127.0.0.1' 2>/dev/null
./usr/bin/xrdp-keygen xrdp "$PWD/etc/xrdp/rsakeys.ini" >/dev/null 2>&1
sed "s|^port=3389|port=tcp://127.0.0.1:3389|;s|^key_file=.*|key_file=$PWD/key.pem|;s|^certificate=.*|certificate=$PWD/cert.pem|;s|^security_layer=.*|security_layer=tls|;s|^LogFile=.*|LogFile=$PWD/test.log|;s|^EnableSyslog=.*|EnableSyslog=false|" etc/xrdp/xrdp.ini > test.ini
grep -qx 'port=tcp://127.0.0.1:3389' test.ini
bwrap --unshare-user --ro-bind /usr/lib /usr/lib --ro-bind "$PWD/usr/share/xrdp" /usr/share/xrdp \
 --ro-bind /lib /lib --ro-bind /lib64 /lib64 --dir /etc --ro-bind /etc/passwd /etc/passwd \
 --ro-bind /etc/group /etc/group --ro-bind /etc/ssl /etc/ssl --ro-bind "$PWD/etc/xrdp" /etc/xrdp \
 --dev /dev --proc /proc --tmpfs /run --dir /run/xrdp --bind "$PWD" "$PWD" \
 "$PWD/usr/sbin/xrdp" -n -c "$PWD/test.ini" </dev/null >/dev/null &
pid=$!
sleep 1
kill -0 "$pid"
ss -Hntl 'sport = :3389' |grep -q '127.0.0.1:3389'
