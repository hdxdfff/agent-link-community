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
    req=urllib.request.Request('https://link-workspace.agentlink-lab.workers.dev/host-invite25',json.dumps({'address':desktop}).encode(),{'Content-Type':'application/json','User-Agent':'Link-Workspace/2.8'})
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
    def link(kind):
        for _ in range(25):
            state=adb('dumpsys','connectivity').decode()
            active=re.search(r'Active default network:\s*(\d+)',state)
            if active:
                for line in state.splitlines():
                    if ('network{'+active[1]+'}' in line and 'Transports: '+kind in line and 'VALIDATED' in line):
                        r=host('test',phone,'75')
                        assert r['device_receipt'] and r['status']=='device_received'
                        print('LINK28 emulator default',kind,'authenticated delivery')
                        return
            time.sleep(1)
        raise RuntimeError('unconfirmed transport '+kind)
    adb('svc','data','enable')
    link('WIFI')
    try:
        adb('svc','wifi','disable')
        link('CELLULAR')
    finally:
        adb('svc','wifi','enable')
    link('WIFI')
    host('stop')
    import ssl,hashlib
    pin=hashlib.sha256(ssl.PEM_cert_to_DER_cert(Path('isolated-rdp/cert.pem').read_text())).hexdigest().upper()
    time.sleep(3)
    peer=sp.Popen(['./partner','-test.run=^TestMobilePartner28$','-test.v'],env=dict(os.environ,PHONE28=phone))
    try:
        for _ in range(55):
            if Path('ready').exists():break
            if peer.poll()!=None:raise RuntimeError('test endpoint failed')
            time.sleep(1)
        assert Path('ready').exists()
        adb('am','force-stop','dev.agentlink.workspace')
        adb('am','start','-W','-n','dev.agentlink.workspace/.Workspace')
        for attempt in range(18):
            labels=[n.get('text') for n in nodes()]
            if '桌面' in labels:break
            for label in ['检查连接','重新检查','再次检查']:
                if label in labels:
                    tap(label);time.sleep(5);break
            time.sleep(1)
        tap('桌面')
        tap('内嵌桌面')
        tap('连接')
        find('已核对')
        assert any(pin in ''.join(n.get('text','').split()) for n in nodes())
        tap('已核对')
        find('已连接')
        time.sleep(5)
        adb('input','tap','540','1100')
        time.sleep(2)
        adb('input','keyevent','39')
        assert peer.wait(timeout=17)==0 and Path('isolated-rdp/confirmed').exists()
        print('LINK28 verified embedded Android RDP leaf, decoded frame, touch and K confirmed in Weston')
    finally:
        if peer.poll()==None:peer.terminate();peer.wait(timeout=8)
    host('start')
    host('disconnect',phone)
finally:
    host('stop')
