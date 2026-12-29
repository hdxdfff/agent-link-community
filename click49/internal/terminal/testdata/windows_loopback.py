"""Windows loopback check. No system SSHD, no shell and no non-test credentials."""
from pathlib import Path
import os, sys, asyncio, tempfile, subprocess, time, secrets, re, logging, threading, queue, json
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root/"packages"))
import signal
import asyncssh
from winpty import PtyProcess
logging.disable(logging.CRITICAL)
binary=root/"agentlink-terminal.exe"
flags=subprocess.CREATE_NO_WINDOW
sysdir=Path(os.environ["SystemRoot"])/"System32"
count={"auth":0,"tty":0,"echo":0,"sessions":0}
stage="setup"
def mark(s):
    global stage
    stage=s
def success(s):
    print("PASS",s,flush=True)
def clean(s):
    tags=("permission denied","invalid","private key","failed","system openssh","saving key","permissions",
     "handshake","identit","unsupported","bad configuration","cannot open","local device records unavailable","paired desk",
     "no single trusted","not private","type desk","file not found","is not recognized","error loading","load key","unknown option",
     "too open","no such file","inaccessible","could not","connecting to","revoked","changed","exited unsuccessfully",
     "terminal","no longer matches","the specified","bad owner","not paired","canceled","protected","known_hosts",
     "hostname","cannot save","access is denied","key_load","console","in use","publickey","ssh closed","timeout","timed out")
    return ",".join(t for t in tags if t in s.lower())

class Session(asyncssh.SSHServerSession):
    def __init__(self):
        self.tty=False
        self.nonce=secrets.token_hex(4)
        self.buf=""
    def connection_made(self,chan):
        self.chan=chan
    def pty_requested(self,term_type,term_size,term_modes):
        self.tty=True
        count["tty"]+=1
        return True
    def shell_requested(self):
        return self.tty
    def session_started(self):
        count["sessions"]+=1
        self.chan.write("agentlink-ready-"+self.nonce+"\r\n")
    def data_received(self,data,datatype):
        if len(self.buf)+len(data)>128:
            self.chan.exit(2)
            return
        self.buf+=data.replace("\r","\n")
        while "\n" in self.buf:
            line,_,self.buf=self.buf.partition("\n")
            if line=="confirm-"+self.nonce:
                count["echo"]+=1
                self.chan.write("device-verified-"+self.nonce[::-1]+"\r\n")
            if line=="exit":
                self.chan.write("terminal-closed\r\n")
                self.chan.exit(0)
                return

disconnected=threading.Event()
class Server(asyncssh.SSHServer):
    def connection_made(self,conn):disconnected.clear()
    def connection_lost(self,exc):disconnected.set()
    def public_key_auth_supported(self):return True
    def validate_public_key(self,username,key):return username=="fixture" and key==allowed
    def auth_completed(self):count["auth"]+=1
    def session_requested(self):return Session()
    def validate_ca_key(self,*args):return False

class Console:
    def __init__(self,env):
        self.screen=""
        self.q=queue.Queue()
        self.p=PtyProcess.spawn([str(binary),"open","desk","--minutes","1"],cwd=str(root),env=env,dimensions=(48,132))
        def read():
            try:
                while True:
                    b=self.p.read(8192)
                    if not b:break
                    self.q.put(b)
            except Exception:pass
            self.q.put(None)
        threading.Thread(target=read,daemon=True).start()
    def expect(self,expr,timeout=10):
        end=time.monotonic()+timeout
        while time.monotonic()<end:
            text=re.sub(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*\x07)","",self.screen)
            found=re.search(expr,text,re.I)
            if found:return found
            try:b=self.q.get(timeout=0.1)
            except queue.Empty:continue
            if b is None:break
            self.screen+=b
        print("terminal diagnostic",clean(self.screen),flush=True)
        raise RuntimeError("terminal output")
    def send(self,s):self.p.write(s+"\r")
    def close(self):
        t=time.monotonic()+3
        while self.p.isalive() and time.monotonic()<t:time.sleep(.05)
        alive=self.p.isalive()
        self.p.close(force=True)
        assert not alive
    def start(self):
        self.expect("press Enter to cancel")
        self.send("desk")
        return self.expect(r"agentlink-ready-([0-9a-f]{8})").group(1)

def exercise(home,env,server_key,port):
    def cli(*args,ok=True,expect=""):
        p=subprocess.run([str(binary),*args],cwd=root,env=env,input=b"",capture_output=True,timeout=7,creationflags=flags)
        msg=(p.stdout+p.stderr).decode(errors="replace")
        if (p.returncode==0)!=ok or expect not in msg:
            print("client diagnostic",p.returncode,clean(msg),flush=True)
            raise RuntimeError("cli")
        return msg
    mark("Windows isolated known_hosts")
    assert 0<port<65536
    pub=server_key.export_public_key("openssh")
    known=home/".ssh"/"known_hosts"
    known.write_bytes(f"[127.0.0.1]:{port} ".encode()+pub)
    add=("add","desk","fixture@127.0.0.1","--port",str(port),"--key","id_lab")
    mark("Windows host pin")
    cli(*add,expect="Paired desk")
    cli("status","desk",expect="paired")
    success("Windows pinned pairing, isolated key only")
    mark("no redirected terminal")
    cli("open","desk",ok=False,expect="local interactive")
    success("Windows refuses redirected stdin")
    mark("Windows real terminal")
    c=Console(env)
    try:
        challenge=c.start()
        mark("Windows challenge")
        c.send("confirm-"+challenge)
        c.expect("device-verified-"+challenge[::-1])
        cli("status","desk",expect="in use")
        success("Windows OpenSSH PTY challenge and response")
        c.send("exit")
        c.expect("SSH closed")
    finally:c.close()
    mark("Windows privacy")
    history=cli("history","desk",expect="closed")
    assert challenge not in history and "fixture" not in history and "127.0.0.1" not in history
    success("Windows clean exit and metadata only")
    mark("Windows revocation")
    c=Console(env)
    try:
        c.start()
        tm=time.monotonic()
        cli("revoke","desk",expect="Revoked")
        c.expect("changed or revoked",3)
        delay=round((time.monotonic()-tm)*1000)
        assert delay<2000
    finally:c.close()
    cli("status","desk",ok=False,expect="not paired")
    success(f"Windows live revocation in {delay} ms")
    assert count["auth"]==2 and count["tty"]==2 and count["echo"]==1 and count["sessions"]==2
    success("two public key logins, two PTYs and one challenge")
    mark("Windows interrupted terminal")
    cli(*add,expect="Paired desk")
    c=Console(env)
    try:
        c.start()
        assert c.p.isalive() and not disconnected.is_set()
        os.kill(c.p.pid,signal.SIGTERM)
        assert disconnected.wait(4)
    finally:c.close()
    success("Windows abrupt launcher exit closed the SSH stream")
    mark("Windows deadline")
    c=Console(env)
    try:
        started=time.monotonic()
        c.start()
        c.expect("session time reached",66)
        elapsed=time.monotonic()-started
        assert 59<=elapsed<=65 and disconnected.wait(3)
        success("Windows one minute timeout in %.2f s"%elapsed)
    finally:c.close()
    events=cli("history","desk",expect="interrupted")
    assert "expired" in events
    cli("revoke","desk",expect="Revoked")
    success("Windows recovered interrupted event without reconnecting")
    records=home/"AppData"/"Roaming"/"AgentLink49"/"terminal-v1"
    assert (records/"devices.json").is_file() and not list(records.glob("session-*"))
    assert json.loads((records/"devices.json").read_text())["Devices"]=={}
    success("Windows isolated device records verified")

async def main():
    global allowed
    with tempfile.TemporaryDirectory(prefix="winguest-",dir=root) as temp:
        home=Path(temp)
        assert home.parent==root
        mark("isolated file permissions")
        sid=subprocess.check_output([str(sysdir/"whoami.exe"),"/user","/fo","csv","/nh"],creationflags=flags)
        user=re.search(rb'S-1-5-[0-9-]+',sid)[0].decode()
        subprocess.run([str(sysdir/"icacls.exe"),str(home),"/inheritance:r","/grant:r",f"*{user}:(OI)(CI)F"],check=True,creationflags=flags,capture_output=True)
        env={k:v for k,v in os.environ.items() if k.upper() in {"WINDIR","SYSTEMROOT","PROGRAMDATA","SYSTEMDRIVE","COMSPEC","PATHEXT"}}
        env.update(USERPROFILE=temp,HOME=temp,TMP=temp,TEMP=temp,APPDATA=str(home/"AppData"/"Roaming"),
            LOCALAPPDATA=str(home/"AppData"/"Local"),PATH=str(sysdir)+";"+str(sysdir/"OpenSSH"),TERM="xterm-256color")
        ssh=home/".ssh"
        ssh.mkdir()
        mark("disposable SSH key creation")
        subprocess.run([str(sysdir/"OpenSSH"/"ssh-keygen.exe"),"-q","-N","","-t","ed25519","-f",str(ssh/"id_lab"),"-C","isolated"],
            env=env,check=True,stdin=subprocess.DEVNULL,capture_output=True,timeout=7,creationflags=flags)
        allowed=asyncssh.read_public_key(ssh/"id_lab.pub")
        host=asyncssh.generate_private_key("ssh-ed25519")
        mark("loopback test listener")
        server=await asyncssh.create_server(Server,"127.0.0.1",0,server_host_keys=[host],config=None,encoding="utf-8",
            password_auth=False,kbdint_auth=False,agent_forwarding=False,x11_forwarding=False,login_timeout=10)
        try:
            await asyncio.to_thread(exercise,home,env,host,server.get_port())
        finally:
            server.close()
            await server.wait_closed()
    assert not home.exists()
    success("loopback test server closed, temporary keys removed")
if __name__=="__main__":
    if not __debug__:raise RuntimeError("requires Python assertions")
    try:asyncio.run(main())
    except BaseException as exc:
        print("FAIL",stage,type(exc).__name__,count,flush=True)
        raise SystemExit(1) from None
