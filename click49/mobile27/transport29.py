"""Condition the disposable emulator before registering a test identity.
Never run against a phone. No application traffic or operator data is used.
"""
import os,re,subprocess as sp,time

def route():
    state=sp.check_output(['adb','shell','dumpsys','connectivity'],timeout=15).decode()
    active=re.search(r'Active default network:\s*(\d+)',state)
    if active:
        for line in state.splitlines():
            if 'network{'+active[1]+'}' not in line:continue
            match=re.search(r'Transports: (WIFI|CELLULAR)\b',line)
            if match:
                return active[1],match[1],bool(re.search(r'\bVALIDATED\b',line))
    return None,'pending',False

def preflight():
    if (os.getenv('RUNNER_ENVIRONMENT')!='github-hosted' or os.getenv('GITHUB_REPOSITORY')!='hdxdfff/agent-link-community'
        or not re.fullmatch(rb'emulator-\d+',sp.check_output(['adb','get-serialno']).strip())
        or sp.check_output(['adb','shell','getprop','ro.kernel.qemu']).strip()!=b'1'):
        raise RuntimeError('temporary emulator only')
    def adb(*args):
        sp.run(['adb',*args],check=True,timeout=12,stdout=sp.DEVNULL)
    def wait(kind,seconds):
        for _ in range(seconds):
            if route()[1:]==(kind,True):return True
            time.sleep(1)
        return False
    # Keep the virtual data modem attached while the Wi-Fi radio is selected.
    adb('shell','settings','put','global','mobile_data_always_on','1')
    try:
        adb('shell','svc','wifi','disable')
        for attempt in range(2):
            if attempt:
                adb('shell','svc','data','disable')
                adb('emu','gsm','data','unregistered')
                time.sleep(3)
            adb('emu','gsm','voice','home')
            adb('emu','gsm','data','home')
            adb('shell','svc','data','enable')
            if wait('CELLULAR',40):
                print('LINK29 preflight validated cellular',attempt+1)
                break
        else:raise RuntimeError('no validated cellular service before app install')
    finally:
        adb('shell','svc','wifi','enable')
    if not wait('WIFI',45):raise RuntimeError('no validated Wi-Fi before app install')
    print('LINK29 preflight validated Wi-Fi')

if __name__=='__main__':preflight()
