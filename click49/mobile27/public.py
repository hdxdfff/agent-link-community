"""Bounded exchange between a clean Android emulator and disposable Ubuntu profile."""
import json,os,re,subprocess as sp,time,urllib.request,xml.etree.ElementTree as ET
from pathlib import Path
assert os.getenv('RUNNER_ENVIRONMENT')=='github-hosted' and os.getenv('GITHUB_REPOSITORY')=='hdxdfff/agent-link-community'
assert Path.cwd()==Path(os.environ['RUNNER_TEMP'])/'link27'
os.environ['AGENT_LINK_HOST_HOME']=str(Path.cwd()/'isolated-peer')
def host(*args):
    p=sp.run(['./agentlink-host','host',*args],stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=95)
    if p.returncode:raise RuntimeError('peer operation failed '+args[0])
    return json.loads(p.stdout or '{}')
def adb(*args):
    return sp.check_output(['adb','shell',*args],timeout=20)
def nodes():
    adb('uiautomator','dump','/sdcard/ui.xml')
    return list(ET.fromstring(adb('cat','/sdcard/ui.xml')).iter('node'))
def find(label):
    for _ in range(5):
        for n in nodes():
            if label=='input' and n.get('class')=='android.widget.EditText':return n
            if n.get('text')==label and n.get('enabled')=='true':return n
        time.sleep(1)
    raise RuntimeError('missing control '+label)
def tap(label):
    n=find(label)
    a,b,c,d=map(int,re.findall('[0-9]+',n.get('bounds')))
    assert c>a and d>b
    adb('input','tap',str((a+c)//2),str((b+d)//2))
    time.sleep(.6)
phone=Path('expected').read_text()
assert re.fullmatch('@al_[a-z0-9_]+',phone)
host('start')
try:
    desktop=host('address')['address']
    assert phone!=desktop
    host('sync')
    req=urllib.request.Request('https://link-workspace.agentlink-lab.workers.dev/host-invite25',json.dumps({'address':desktop}).encode(),{'Content-Type':'application/json','User-Agent':'Link-Workspace/2.7'})
    with urllib.request.urlopen(req,timeout=15) as r:code=json.load(r)['code']
    assert re.fullmatch('[0-9]{10}',code)
    tap('input')
    adb('input','text',code)
    if b'mInputShown=true' in adb('dumpsys','input_method'):adb('input','keyevent','4')
    time.sleep(1)
    tap('查找设备')
    assert any(n.get('text')==desktop for n in nodes())
    print('LINK27 Android resolved the single-use code to the expected Ubuntu identity')
    tap('发送配对申请')
    for i in range(26):
        host('sync')
        if phone in json.dumps(host('contacts')):break
        time.sleep(2)
    else:raise RuntimeError('no matching request')
    host('accept',phone)
    host('sync')
    time.sleep(7)
    receipt=host('test',phone,'75')
    assert receipt['device_receipt'] and receipt['status']=='device_received'
    print('LINK27 published Ubuntu to Android encrypted text and authenticated device receipt')
    host('disconnect',phone)
finally:
    host('stop')
