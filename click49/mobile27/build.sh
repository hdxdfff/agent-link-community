#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=${RUNNER_TEMP:?}/link27
mkdir -p "$work"/{classes,res/xml,res/drawable,lib/arm64-v8a,lib/x86_64}
sdk=${ANDROID_HOME:?}
bt=$sdk/build-tools/35.0.0
android=$sdk/platforms/android-35/android.jar
ndk=${ANDROID_NDK_LATEST_HOME:-$ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin
cp mobile27/network.xml "$work/res/xml/"
cp mobile27/link.png "$work/res/drawable/"
"$bt/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$bt/aapt2" link -I "$android" --manifest mobile27/AndroidManifest.xml -o "$work/base.apk" "$work/res.zip"
javac -source 8 -target 8 -classpath "$android" -d "$work/classes" mobile27/Workspace.java mobile27/Desktop.java
"$bt/d8" --min-api 28 --lib "$android" --output "$work" "$work"/classes/dev/agentlink/workspace/*.class
# Keep the platform interface reader, omit unsupported Go private zone caches.
src=$(go mod download -json github.com/wlynxg/anet@v0.0.5 | python3 -c 'import json,sys;print(json.load(sys.stdin)["Dir"])')/interface_android.go
mkdir -p "$work/anet"
cp "$(dirname "$src")/"{*.go,go.mod,go.sum,LICENSE} "$work/anet/"
chmod u+w "$work/anet/interface_android.go"
sed '/zoneCache/d' "$src" > "$work/anet/interface_android.go"
cp go.mod "$work/build.mod";cp go.sum "$work/build.sum"
go mod edit -modfile="$work/build.mod" -replace "github.com/wlynxg/anet=$work/anet"
python3 mobile27/prepare28.py "$work"
bash mobile27/check-viewer.sh "$work"
cp "$work/rdp28/LICENSE" "$work/RDP-LICENSE.txt"
go mod download -modfile="$work/build.mod" github.com/pion/dtls/v2 github.com/pion/transport/v2
build(){
 env GOOS=android GOARCH="$1" CGO_ENABLED=1 CC="$ndk/${2}-linux-android28-clang" go build -overlay "$work/rdp-overlay.json" -modfile "$work/build.mod" -mod=mod -buildvcs=false -trimpath -ldflags='-s -w -extldflags=-Wl,-z,max-page-size=16384' -o "$work/lib/$3/liblinkhost.so" .
}
build arm64 aarch64 arm64-v8a
build amd64 x86_64 x86_64
cd "$work"
zip -q base.apk classes.dex RDP-LICENSE.txt lib/arm64-v8a/liblinkhost.so lib/x86_64/liblinkhost.so
"$bt/zipalign" -f 4 base.apk Link-unsigned.apk
sha256sum Link-unsigned.apk
