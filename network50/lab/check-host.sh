#!/usr/bin/env bash
# Headless reproduction of the desktop and host checks, with no cloud identity.
# Supply a fresh output folder. NODE_PATH points to a directory with esbuild
# and Miniflare 4, PW_MODULES to the Playwright modules directory. Use the
# matching Chromium from PLAYWRIGHT_BROWSERS_PATH and Go from go.mod.
set -euo pipefail
umask 077
: "${NODE_PATH:?set NODE_PATH}"
export GOTOOLCHAIN=local GOSUMDB=off GOPROXY=off
PW30="${PW_MODULES:-$NODE_PATH}"
browser="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
node=$(realpath "$(command -v node)")
Q=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -m 700 -- "${1:?new output directory}"
root=$(realpath -- "$1")
PAIR30="$root/pair"
export PAIR30
mkdir -m 700 "$PAIR30" "$root/verify" "$root/host"
cd "$Q/click49"
GOSUMDB=off GOPROXY=off node - <<'JS'
const {join}=require('node:path'),fs=require('node:fs'),cp=require("node:child_process"),p=process.env.PAIR30,city='127.0.0.1:42479'
const Replace={}
for(const [name,from,to]of [
 ['network.go','directory+"/v1/"+op','"http://'+city+'"+"/v1/"+op'],
 ['live.go','wss://agent-link-names.agentlink-lab.workers.dev','ws://'+city],
 ['withdraw.go','directory+"/v1/','"http://'+city+'"+"/v1/'],
 ['wire.go','const market = origin + "/v1/"','const market = "http://127.0.0.1:42478/v1/"']
]){
 const f=join(process.cwd(),name), out=join(p,name),text=fs.readFileSync(f,'utf-8')
 if(text.split(from).length!==2)throw Error(name)
 Replace[f]=out
 fs.writeFileSync(out,text.replace(from,to))
}
fs.writeFileSync(join(p,'accounts.json'),JSON.stringify({Replace}))
const bundle=require('esbuild').buildSync({entryPoints:['../network50/entry.mjs'],platform:'node',bundle:true,target:'es2022',format:'esm',write:false}).outputFiles[0].text
fs.writeFileSync(join(p,'relay.mjs'),bundle)
const settings=JSON.parse(fs.readFileSync('../network50/wrangler.jsonc','utf-8'))
fs.writeFileSync(join(p,'names.json'),JSON.stringify({date:settings.compatibility_date,flags:settings.compatibility_flags,limits:settings.ratelimits[0]}))
JS
CGO_ENABLED=0 GOSUMDB=off GOPROXY=off go build -p 4 -buildvcs=false -overlay "$PAIR30/accounts.json" -ldflags="-s -w" -o "$PAIR30/client" .

cp "$Q/network50/lab/contact-pair.cjs" "$PAIR30/run.cjs"
for mode in verify host;do
ulimit -c 0
ulimit -f 65536

bwrap --unshare-all --die-with-parent --new-session --clearenv --setenv HOME /tmp --setenv PATH /usr/bin --setenv LANG C.UTF-8 --setenv TZ Asia/Shanghai --setenv PLAYWRIGHT_BROWSERS_PATH /browsers --setenv NODE_PATH /modules:/pw --setenv WRANGLER_SEND_METRICS false --setenv TMPDIR /tmp \
 --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --proc /proc --dev /dev --size 134217728 --tmpfs /dev/shm --size 402653184 --tmpfs /tmp --chdir /tmp \
 --ro-bind /etc/ssl/certs /etc/ssl/certs \
 --ro-bind /etc/fonts /etc/fonts \
 --ro-bind /etc/localtime /etc/localtime \
 --ro-bind /etc/ld.so.cache /etc/ld.so.cache \
 --ro-bind /etc/os-release /etc/os-release \
 --ro-bind "$browser" /browsers \
 --ro-bind "$NODE_PATH" /modules \
 --ro-bind "$PW30" /pw \
 --ro-bind "$node" /node \
 --ro-bind "$PAIR30" /pair --cap-drop ALL \
 --bind "$root/$mode" /report -- /node /pair/run.cjs "--$mode"
done
