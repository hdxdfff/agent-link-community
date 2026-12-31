#!/bin/bash
set -eu
[[ $GITHUB_ACTIONS == true && $LAB == graphics && $1 =~ ^127\.0\.0\.1:[0-9]+$ && $DISPLAY == :* ]]
app=$PWD/lab22/paint.py
cd "$XDG_RUNTIME_DIR"
export HOME=$PWD
f=$(openssl x509 -in cert.pem -noout -fingerprint -sha256|cut -d= -f2|tr -d ':'|tr A-F a-f)
# Kiosk requires cliprdr. Both endpoints use empty disposable displays.
timeout -k 2 42s xfreerdp3 /client-hostname:link-test /timeout:30000 "/v:$1" /sec:tls "/cert:fingerprint:sha256:$f" +clipboard -wallpaper /size:900x640 /u: /p: >viewer.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true;wait "$pid" || :;tail -6 paint.log 2>/dev/null || true;head -12 viewer.log|cut -c1-186;tail -18 weston.log|cut -c1-154' EXIT
sleep 3
kill -0 "$pid"
GDK_BACKEND=wayland timeout -k 2 35s /usr/bin/python3 "$app" >paint.log 2>&1 &
/usr/bin/python3 - <<'PY'
import subprocess,time,os
from PIL import ImageGrab
def wait(color):
 for _ in range(65):
  im=ImageGrab.grab(xdisplay=os.environ['DISPLAY']).convert('RGB')
  if all(abs(a-b)<18 for a,b in zip(color,im.getpixel((340,220)))):
   print("LINK22 received framebuffer",color,flush=True)
   return
  time.sleep(.15)
 raise RuntimeError("missing frame, got "+str(im.getpixel((340,220))))
wait((54,75,219))
subprocess.run(["xdotool","mousemove","320","220","click","1"],check=True)
wait((0,172,144))
subprocess.run(["xdotool","key","k"],check=True)
wait((242,164,42))
assert os.path.isfile("confirmed")
PY
