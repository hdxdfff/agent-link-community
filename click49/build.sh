#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
out="${1:?supply a dedicated output directory}"
mkdir -p "$out"
out=$(realpath "$out")
export CGO_ENABLED=0
for target in linux/amd64 windows/amd64 linux/arm64 darwin/arm64 windows/arm64 darwin/amd64; do
 export GOOS=${target%/*} GOARCH=${target#*/}
 arch=$GOARCH
 if [ "$arch" = amd64 ];then arch=x64;fi
 flags='-s -w'
 exe=AgentLink
 case "$GOOS" in
 windows) os=Windows;exe=AgentLink.exe;installer=Install-Windows.cmd;flags="$flags -H=windowsgui";;
 linux) os=Linux;installer=Install-Linux.sh;;
 darwin) os=macOS;installer=Install-macOS.command;;
 esac
 name="AgentLink-5.2.16-$os-$arch"
 mkdir "$out/$name"
 go build -p 5 -trimpath -buildvcs=false -ldflags="$flags" -o "$out/$name/$exe" .
 cp README.md THIRD_PARTY.txt "$out/$name/"
 cp HOST.md "$out/$name/"
 mkdir -p "$out/$name/sdk"
 cp sdk/agentlink_a2a.py sdk/a2a_local.py sdk/requirements-a2a.txt sdk/A2A.md sdk/test_agentlink_a2a.py sdk/test_a2a_exchange.py sdk/test_local_diagnostics.py "$out/$name/sdk/"
 cp sdk/stop-proof.mjs sdk/agentlink52.py sdk/agentlink52.mjs sdk/README.md "$out/$name/sdk/"
 if [ "$GOOS" = windows ];then sed 's/$/\r/' "$installer" >"$out/$name/$installer";else install -m755 "$installer" "$out/$name/";fi
 python3 -IB zip_desktop.py "$out/$name" "$exe" "$installer"
 if [ "$GOOS/$GOARCH" = windows/amd64 ];then cp "$out/$name/$exe" "$out/$name.exe";fi
 echo "$name"
done
python3 -IB sdk/pack_a2a.py "$out/a2a"
cp "$out/a2a/AgentLink-5.2.16-A2A-SDK.zip" "$out/"
(cd "$out";sha256sum AgentLink-5.2.16-*.zip AgentLink-5.2.16-*.exe >SHA256SUMS)
