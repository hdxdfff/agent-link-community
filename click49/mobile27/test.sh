#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$RUNNER_TEMP/link27"
(cd "$here/.."; test -x "$RUNNER_TEMP/link27/agentlink-host" || go build -o "$RUNNER_TEMP/link27/agentlink-host" .; go test -c -o "$RUNNER_TEMP/link27/partner" .)
sdk=$ANDROID_HOME
export PATH="$sdk/emulator:$sdk/platform-tools:$sdk/cmdline-tools/latest/bin:$PATH"
bt=$sdk/build-tools/35.0.0
if ! test -s test.apk; then
keytool -genkeypair -alias temporary -keyalg RSA -keysize 2048 -validity 2 -keystore test.p12 -storepass changeit -dname "CN=Disposable Lab" >/dev/null 2>&1
"$bt/apksigner" sign --ks test.p12 --ks-pass pass:changeit --out test.apk Link-unsigned.apk
fi
"$bt/apksigner" verify test.apk
sys='system-images;android-35;google_apis;x86_64'
sdkmanager "$sys" >/dev/null
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd -n link27 -k "$sys" --path "$ANDROID_AVD_HOME/link27.avd" --force
test -s "$ANDROID_AVD_HOME/link27.avd/config.ini"
printf 'avd.ini.encoding=UTF-8\npath=%s/link27.avd\ntarget=android-35\n' "$ANDROID_AVD_HOME" > "$ANDROID_AVD_HOME/link27.ini"
# A hardware keyboard keeps the pairing field visible in the WebView.
config="$ANDROID_AVD_HOME/link27.avd/config.ini"
sed -i '/^hw.keyboard[[:space:]]*=/d' "$config"
printf '\nhw.keyboard=yes\n' >> "$config"
emulator -list-avds
if ! test -w /dev/kvm;then sudo chgrp "$(id -gn)" /dev/kvm && sudo chmod g+rw /dev/kvm;fi
sudo apt-get -qq update
sudo apt-get -qy install --no-install-recommends libpulse0 libxkbcommon-x11-0 libxcb-cursor0 libnss3 libasound2t64 libgl1

adb start-server
emulator -version
df -h .
emulator -avd link27 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader -memory 2048 -cores 2 -partition-size 2048 > emulator.log 2>&1 &
pid=$!
trap 'adb emu kill >/dev/null 2>&1 || true' EXIT
for i in {1..90};do
 if ! kill -0 "$pid" 2>/dev/null;then grep -Ei "PANIC|ERROR|FATAL|missing|failed|space|not found|warning" emulator.log|cut -c1-160|tail -14;exit 1;fi
 if adb devices|grep -q 'emulator-.*device$';then break;fi
 sleep 2
done
timeout 10 adb wait-for-device || { grep -Ei "PANIC|ERROR|FATAL|failed|space|not found" emulator.log|cut -c1-160|tail -14;exit 1; }
for i in {1..60};do
 if adb shell getprop sys.boot_completed|grep -q 1;then break;fi
 sleep 2
done
adb shell input keyevent 82
python3 -u "$here/transport29.py"
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1200000
adb install -t test.apk
adb shell settings put secure show_ime_with_hard_keyboard 0
adb shell wm size 1080x2300
adb shell wm density 350
sleep 8
(cd "$here/.."; AL_MOBILE28=1 AL_HOUR28=1 AL_TEST_SIDE=ubuntu AL_TEST_HOME="$RUNNER_TEMP/link27" bash lab23/kiosk.sh)
for turn in 1 2;do
 adb shell am start -W -n dev.agentlink.workspace/.Workspace
 : > window.xml
 for i in {1..32};do
  sleep 2
  # Fresh, disposable emulator only. Never tap on a system or unrelated window.
  if ! adb shell dumpsys window | grep 'mCurrentFocus' | grep 'dev.agentlink.workspace' >/dev/null;then
    if (( i % 6 == 0 ));then
      echo "LINK31 restore test activity focus after emulator startup"
      adb shell am start -W -n dev.agentlink.workspace/.Workspace >/dev/null
    fi
    continue
  fi
  snapshot="/sdcard/link31-$turn-$i.xml"
  adb shell uiautomator dump "$snapshot" >/dev/null 2>&1 || continue
  adb exec-out cat "$snapshot" > window.xml || continue
  if ! grep -q 'package="dev.agentlink.workspace"' window.xml;then continue;fi
  if (( i % 8 == 0 ));then echo "LINK31 waiting for device home, test activity visible";fi
  if grep -q '我的设备' window.xml; then break;fi
  if grep -q '连接未建立' window.xml;then
    echo "LINK27 foreground not ready, invoking visible retry"
    sleep 4
    adb shell input tap 540 1120
  fi
 done
 if ! grep -q '我的设备' window.xml;then
  adb shell dumpsys connectivity | grep -c VALIDATED || true
  grep -oE "连接未建立|正在打开设备中心|我的设备|添加设备" window.xml | head || true
  echo "Host not ready";exit 1
 fi
 python3 - "$turn" <<'PY'
import sys,re,subprocess,xml.etree.ElementTree as ET
root=ET.parse('window.xml')
nodes=list(root.iter('node'))
assert any('添加设备' in n.get('text','') for n in nodes)
id=re.search(r'@al_[a-zA-Z0-9_-]+',open('window.xml').read())
if id:
 if sys.argv[1]=='1':open('expected','w').write(id.group())
 else:assert id.group()==open('expected').read();print('LINK27 preserved device address')
target=next(n for n in nodes if '添加设备' in n.get('text',''))
a,b,c,d=map(int,re.findall('[0-9]+',target.get('bounds')))
subprocess.run(['adb','shell','input','tap',str((a+c)//2),str((b+d)//2)],check=True)
PY
 : > dialog.xml
 for attempt in {1..7};do
  sleep 2
  adb shell uiautomator dump /sdcard/pair-$turn-$attempt.xml >/dev/null 2>&1 || continue
  adb exec-out cat /sdcard/pair-$turn-$attempt.xml > dialog.xml || continue
  if grep -q '生成配对码' dialog.xml;then break;fi
  if [[ "$attempt" == 3 ]] && grep -q '我的设备' dialog.xml;then
   python3 - <<'RETRY'
import re,subprocess,xml.etree.ElementTree as ET
el=next(n for n in ET.parse("dialog.xml").iter("node") if "添加设备" in n.get("text",""))
a,b,c,d=map(int,re.findall("[0-9]+",el.get("bounds")))
subprocess.run(["adb","shell","input","tap",str((a+c)//2),str((b+d)//2)],check=True)
RETRY
  fi
 done
 grep -q '生成配对码' dialog.xml
 echo "LINK27 emulator device page and pairing dialog verified $turn"
 if [[ "$turn" == 2 && -x ./agentlink-host ]];then
   python3 -u "$here/public.py"
 fi
 adb shell am force-stop dev.agentlink.workspace
 sleep 2
done
