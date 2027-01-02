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
    # Never act on the previous activity's XML if the accessibility dump failed.
    for _ in range(4):
        path='/sdcard/link-'+str(time.monotonic_ns())+'.xml'
        result=adb('uiautomator','dump',path)
        if path.encode() in result:
            raw=adb('cat',path)
            adb('rm','-f',path)
            tree=list(ET.fromstring(raw).iter('node'))
            own=[n for n in tree if n.get('package')=='dev.agentlink.workspace']
            if own:return own
        time.sleep(1)
    raise RuntimeError('no fresh Link foreground snapshot')
def find(label):
    for _ in range(5):
        for n in nodes():
            if label=='input' and n.get('class')=='android.widget.EditText':return n
            if n.get('enabled')=='true' and (n.get('text')==label or (label=='添加设备' and label in n.get('text',''))):return n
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
    req=urllib.request.Request('https://link-workspace.agentlink-lab.workers.dev/host-invite25',json.dumps({'address':desktop}).encode(),{'Content-Type':'application/json','User-Agent':'Link-Workspace/2.9'})
    with urllib.request.urlopen(req,timeout=15) as r:code=json.load(r)['code']
    assert re.fullmatch('[0-9]{10}',code)
    # Reopen from the home screen once if the sheet was dismissed.
    # The Link sheet focuses its single input. Android WebView may expose it
    # as a generic HTML field instead of an Android EditText.
    opened=False
    for attempt in range(6):
        view=nodes()
        editor=any(n.get('class')=='android.widget.EditText' for n in view)
        sheet=any('生成配对码' in n.get('text','') for n in view)
        home=any('我的设备' in n.get('text','') for n in view)
        print('LINK29 pairing form home',home,'sheet',sheet,'editor',editor)
        if sheet and editor:
            tap('input')
            break
        if sheet and any(n.get('text')=='发送配对申请' and n.get('enabled')=='false' for n in view):
            # Require Link as the actual focused foreground Activity. Never send
            # input to a system overlay. The lookup button must become enabled.
            focus=adb('dumpsys','window','windows').decode()
            if not re.search(r'mCurrentFocus=.*dev[.]agentlink[.]workspace/',focus):
                focus=adb('dumpsys','window').decode()
            assert re.search(r'mCurrentFocus=.*dev[.]agentlink[.]workspace/',focus)
            print('LINK29 WebView pairing input via existing focus')
            break
        if home and not sheet and not opened:
            tap('添加设备')
            opened=True
        elif sheet:
            adb('input','swipe','530','1400','530','720','500')
        time.sleep(1)
    else:raise RuntimeError('no visible pairing editor')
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
    from transport29 import route
    def link(kind,delivery=True):
        start=time.monotonic()
        last=None
        while time.monotonic()-start<65:
            active,current,valid=route()
            if (current,valid)!=last:
                print('LINK29 emulator transport',current,'validated',valid,'seconds',round(time.monotonic()-start,1))
                last=current,valid
            if current==kind and valid:
                if not delivery:
                    print('LINK28 desktop active network',kind)
                    return
                r=host('test',phone,'75')
                assert r['device_receipt'] and r['status']=='device_received'
                assert route()==(active,kind,True),'route changed during authenticated delivery'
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
        def marker(name,delay=10):
            for _ in range(delay):
                if Path('isolated-rdp',name).exists():
                    print('LINK28 synthetic compositor confirmed',name)
                    return
                time.sleep(1)
            print('LINK28 display active',any(n.get('content-desc')=='远程桌面画面' for n in nodes()))
            raise RuntimeError('No confirmation '+name)
        marker('painted')
        assert any(n.get('content-desc')=='远程桌面画面' for n in nodes())
        time.sleep(2)
        adb('input','tap','270','1040')
        marker('clicked')
        adb('input','keyevent','KEYCODE_J')
        marker('keyboard')
        Path('isolated-rdp/keyboard').unlink()
        Path('isolated-rdp/clicked').unlink()
        time.sleep(6)
        try:
            adb('svc','wifi','disable')
            link('CELLULAR',False)
            time.sleep(5)
            last=''
            for _ in range(24):
                state=next((n.get('text') for n in nodes() if n.get('text') in ['已连接','切网，等待新画面','正在验证主机','等待画面','连接已结束','连接已断开','重连已暂停','连接结束，请断开后重试','正在重连 1/3','正在重连 2/3','正在重连 3/3']),'transition')
                if state!=last:print('LINK28 Android display state',state);last=state
                if state=='已连接':break
                time.sleep(1)
            else:raise RuntimeError('no frame after handover')
            if Path('isolated-rdp/weston.log').read_text(errors='replace').count('matching model')>=2:
                marker('second')
            time.sleep(4)
            adb('input','tap','270','1040')
            marker('clicked')
            adb('input','keyevent','KEYCODE_K')
            marker('keyboard')
            marker('confirmed',4)
            assert route()[1:]==('CELLULAR',True),'desktop route changed'
        finally:
            adb('svc','wifi','enable')
        assert peer.wait(timeout=32)==0
        print('LINK28 verified embedded Android RDP leaf, decoded frame, touch and K confirmed in Weston')
    finally:
        if peer.poll()==None:peer.terminate();peer.wait(timeout=8)
    host('start')
    host('disconnect',phone)
finally:
    sp.run(['./agentlink-host','host','stop'],stdout=sp.DEVNULL,stderr=sp.DEVNULL,timeout=20)
