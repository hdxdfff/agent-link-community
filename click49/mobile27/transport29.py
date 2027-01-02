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

def preflight(restarted=False):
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
    def diagnose():
        # Bounded state flags only. No operator, subscriber or route identifiers.
        state=sp.check_output(['adb','shell','dumpsys','connectivity'],timeout=15).decode()
        sim=sp.check_output(['adb','shell','getprop','gsm.sim.state'],timeout=10).strip()
        print('LINK29 modem diagnostic sim_ready',sim==b'READY','cellular_present',
              'Transports: CELLULAR' in state,'default',*route()[1:])
    # Keep the virtual data modem attached while the Wi-Fi radio is selected.
    adb('shell','settings','put','global','mobile_data_always_on','1')
    adb('shell','svc','data','enable')
    if not wait('WIFI',45):raise RuntimeError('initial emulator network unavailable')
    diagnose()
    try:
        adb('shell','svc','wifi','disable')
        for attempt in range(2):
            if attempt:
                diagnose()
                adb('shell','svc','data','disable')
                adb('emu','gsm','data','unregistered')
                time.sleep(3)
                adb('emu','gsm','voice','home')
                adb('emu','gsm','data','home')
            adb('shell','svc','data','enable')
            if wait('CELLULAR',40):
                print('LINK29 preflight validated cellular',attempt+1)
                break
        else:
            diagnose()
            if restarted:
                raise RuntimeError('no validated cellular service after disposable emulator restart')
            # Only the pristine, guarded CI emulator. Restart once before
            # installing Workspace, then require the complete route check.
            print('LINK31 no validated modem, restarting empty CI emulator once')
            serial=sp.check_output(['adb','get-serialno'],timeout=10).decode().strip()
            if not re.fullmatch('emulator-[0-9]+',serial):
                raise RuntimeError('non-emulator target')
            adb('shell','svc','wifi','enable')
            adb('-s',serial,'reboot')
            sp.run(['adb','-s',serial,'wait-for-device'],check=True,timeout=100)
            for _ in range(80):
                if sp.check_output(['adb','-s',serial,'shell','getprop','sys.boot_completed'],timeout=10).strip()==b'1':
                    break
                time.sleep(2)
            else:raise RuntimeError('emulator reboot timed out')
            adb('shell','input','keyevent','82')
            return preflight(True)
    finally:
        adb('shell','svc','wifi','enable')
    if not wait('WIFI',45):raise RuntimeError('no validated Wi-Fi before app install')
    print('LINK29 preflight validated Wi-Fi')

if __name__=='__main__':preflight()
