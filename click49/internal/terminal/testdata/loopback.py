"""Disposable SSH endpoint. Run only inside the loopback-only test namespace."""
from pathlib import Path
from contextlib import contextmanager
import re
import os
import pty
import select
import signal
import socket
import subprocess
import sys
import time

HOME = Path("/home/fixture")
SSH = HOME / ".ssh"
DAEMON = "/usr/sbin/sshd"
PORT = 24022
DEST = f"[127.0.0.1]:{PORT}"
CLIENT = "/app/agentlink"
TARGET = "fixture@127.0.0.1"


def isolated():
    if (os.getuid()!=1000 or os.environ.get("HOME")!=str(HOME) or HOME.exists()
            or Path("/etc/passwd").exists() or Path("/etc/group").exists()
            or socket.if_nameindex()!=[(1,"lo")] or Path("/etc/machine-id").exists()
            or "CapEff:\t0000000000000000" not in Path("/proc/self/status").read_text()):
        raise SystemExit("requires the disposable test mount and network namespaces")
    os.umask(0o077)
    Path("/etc/passwd").write_text("fixture:x:1000:1000:Test:/home/fixture:/bin/sh\nsshd:x:105:105:SSH:/run/sshd:/bin/false\n")
    Path("/etc/group").write_text("fixture:x:1000:\nsshd:x:105:\n")
    Path("/etc/hosts").write_text("127.0.0.1 localhost\n")
    Path("/etc/nsswitch.conf").write_text("passwd: files\ngroup: files\nhosts: files\n")
    SSH.mkdir(parents=True)
    Path("/run/sshd").mkdir()
    for file in [SSH / "id_ed25519", Path("/tmp/host"), Path("/tmp/other")]:
        subprocess.run(["/usr/bin/ssh-keygen", "-q", "-N", "", "-t", "ed25519", "-f", str(file),"-C","isolated"],
                       check=True, stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    (SSH / "authorized_keys").write_bytes((SSH / "id_ed25519.pub").read_bytes())
    (SSH / "known_hosts").write_text(DEST+" "+Path("/tmp/host.pub").read_text())
    Path("/tmp/console.py").write_text("""
import os, sys, secrets
if not (os.isatty(0) and os.isatty(1)) or os.getenv('SSH_ORIGINAL_COMMAND') or os.getenv('SSH_AUTH_SOCK'):
    raise SystemExit(2)
challenge = secrets.token_hex(5)
print('agent-link-ready ' + challenge, flush=True)
for line in sys.stdin:
    if line.strip() == 'check '+challenge:
        print('device-verified '+challenge[::-1], flush=True)
    elif line.strip() == 'exit':
        print('terminal-closed',flush=True)
        break
    else:
        print('unsupported test input',flush=True)
""")

@contextmanager
def server(host="host"):
    conf = Path("/tmp/sshd_config")
    conf.write_text(f"""ListenAddress 127.0.0.1
Port {PORT}
AddressFamily inet
PidFile /tmp/sshd.pid
HostKey /tmp/{host}
AuthorizedKeysFile .ssh/authorized_keys
AuthenticationMethods publickey
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
AllowUsers fixture
PermitRootLogin no
PermitTTY yes
PermitUserEnvironment no
PermitUserRC no
DisableForwarding yes
UsePAM no
UseDNS no
PrintMotd no
LogLevel VERBOSE
MaxSessions 1
LoginGraceTime 8
ForceCommand /usr/bin/python3 -IB /tmp/console.py
""")
    with open("/tmp/service.log","ab") as stream:
        p = subprocess.Popen([DAEMON,"-D","-e","-f",str(conf)],stdin=subprocess.DEVNULL,stdout=stream,stderr=stream)
        try:
            for _ in range(80):
                if p.poll() is not None:
                    raise RuntimeError("test service stopped")
                if Path("/tmp/sshd.pid").exists():
                    break
                time.sleep(.025)
            else:
                raise RuntimeError("test service unavailable")
            yield p
        finally:
            if p.poll() is None:
                p.terminate()
            p.wait(timeout=4)

def run(*args, ok=True, expect="",stdin=b""):
    cmd=([CLIENT,"terminal"] if os.getenv("DESKTOP") else [CLIENT])+list(args)
    p=subprocess.run(cmd,input=stdin,capture_output=True,timeout=9)
    summary=(p.stdout+p.stderr).decode()
    if (p.returncode==0)!=ok or expect not in summary:
        raise ValueError("unexpected CLI outcome "+args[0]+" "+str(p.returncode)+" "+safe(summary))
    return summary

def safe(s):
    s=re.sub(r"(?i)SHA256:[A-Za-z0-9+/=._-]+","(fingerprint)",s)
    s=re.sub(r"\b[a-z0-9]{10,}\b","(receipt)",s)
    return "".join(c for c in s if 32<=ord(c)<127)[-460:]

class Console:
    def __init__(self):
        self.buf=b""
        self.pid,self.fd=pty.fork()
        if self.pid==0:
            os.execv(CLIENT,([CLIENT,"terminal"] if os.getenv("DESKTOP") else [CLIENT])+["open","desk","--minutes","1"])

    def wait(self,token,timeout=8):
        end=time.monotonic()+timeout
        while token not in self.buf or (token==b"agent-link-ready " and not re.search(rb"agent-link-ready [0-9a-f]{10}", self.buf)):
            left=end-time.monotonic()
            if left<=0:break
            if not select.select([self.fd],[],[],min(.2,left))[0]:
                continue
            try: data=os.read(self.fd,16384)
            except OSError: break
            if not data:break
            self.buf+=data
        if token not in self.buf:
            raise RuntimeError("missing terminal response "+safe(token.decode())+" in "+safe(self.buf.decode(errors="replace")))
    def send(self,line):
        os.write(self.fd,line+b"\n")
    def finish(self,success,timeout=4):
        end=time.monotonic()+timeout
        while time.monotonic()<end:
            pid,status=os.waitpid(self.pid,os.WNOHANG)
            if pid:
                os.close(self.fd)
                assert (os.waitstatus_to_exitcode(status)==0)==success
                return
            time.sleep(.02)
        os.kill(self.pid,signal.SIGKILL)
        os.waitpid(self.pid,0)
        raise RuntimeError("terminal leaked")
    def start(self):
        self.wait(b"press Enter to cancel > ")
        self.send(b"desk")
        self.wait(b"agent-link-ready ")
        self.wait(b"\n",1)
        found=re.search(rb'agent-link-ready ([0-9a-f]{10})',self.buf)
        if not found:raise RuntimeError("no isolated challenge")
        return found.group(1)

def is_client(p):
    try:return p.read_text().strip()=="ssh"
    except FileNotFoundError:return False

def test():
    if not __debug__:raise RuntimeError("requires Python assertions")
    isolated()
    pinfile=SSH/"known_hosts"
    saved=pinfile.read_bytes()
    work=HOME/".config"/"AgentLink49"/"terminal-v1"
    def check(label,passed=True):
        if not passed:raise AssertionError(label)
        print("PASS",label,flush=True)
    add=("add","desk",TARGET,"--port",str(PORT))
    pinfile.write_bytes(b"")
    run(*add,ok=False,expect="known_hosts")
    check("unknown host refused before connection")
    pinfile.write_bytes(saved)
    run(*add,expect="Paired desk")
    run("list",expect="paired")
    run(*add,ok=False,expect="already paired")
    check("pin and alias preserved after repeated add")
    run("open","desk",ok=False,expect="local interactive",stdin=b"desk\n")
    run("open","desk","--command","echo",ok=False)
    check("no piped confirmations or command arguments")
    with server():
        c=Console()
        c.wait(b"press Enter to cancel > ")
        c.send(b"")
        c.wait(b"canceled")
        c.finish(False)
        check("local cancellation opens no session",b"Accepted publickey" not in Path("/tmp/service.log").read_bytes())
        c=Console()
        challenge=c.start()
        c.send(b"check "+challenge)
        c.wait(b"device-verified "+challenge[::-1])
        run("status","desk",expect="in use")
        check("real SSH PTY challenge round trip")
        second=Console()
        second.wait(b"another terminal")
        second.finish(False)
        check("concurrent open refused")
        c.send(b"exit")
        c.wait(b"terminal-closed")
        c.wait(b"SSH closed")
        c.finish(True)
        run("status","desk",expect="paired")
        check("clean exit and persisted binding")
        h=run("history","desk",expect="closed")
        assert "fixture" not in h and "127.0.0.1" not in h
        check("no transcript or challenge in audit",challenge not in (work/"devices.json").read_bytes() and challenge[::-1] not in (work/"devices.json").read_bytes())
    with server("other"):
        c=Console()
        c.wait(b"press Enter to cancel > ")
        c.send(b"desk")
        c.wait(b"SSH exited unsuccessfully")
        c.finish(False)
        check("changed server key blocked",b"agent-link-ready" not in c.buf and b"REMOTE HOST IDENTIFICATION HAS CHANGED" in c.buf)
    pinfile.write_text(DEST+" "+Path("/tmp/other.pub").read_text())
    c=Console()
    c.wait(b"no longer matches")
    c.finish(False)
    check("local known_hosts replacement refused")
    pinfile.write_bytes(saved)
    with server():
        c=Console()
        c.wait(b"press Enter to cancel > ")
        run("revoke","desk",expect="Revoked")
        run(*add,expect="Paired desk")
        c.send(b"desk")
        c.wait(b"changed or revoked")
        c.finish(False)
        check("revoke and re-add never reactivates pending consent")
        c=Console()
        c.start()
        start=time.monotonic()
        run("revoke","desk",expect="Revoked")
        c.wait(b"changed or revoked",3)
        c.finish(False)
        millis=round((time.monotonic()-start)*1000)
        check("active revocation in "+str(millis)+" ms",millis<1500)
        run("status","desk",ok=False,expect="not paired")
        run("open","desk",ok=False,expect="not paired")
        check("revocation persists across processes")
    with server():
        subprocess.run(["/usr/bin/ssh-keygen","-H","-f",str(pinfile)],check=True,capture_output=True)
        run(*add,expect="Paired desk")
        c=Console()
        c.start()
        c.send(b"exit")
        c.wait(b"SSH closed")
        c.finish(True)
        check("OpenSSH hashed known_hosts supported")
        run("revoke","desk")
    with server():
        run(*add,"--key","id_ed25519",expect="Paired desk")
        c=Console()
        c.start()
        os.kill(c.pid,signal.SIGKILL)
        _,status=os.waitpid(c.pid,0)
        assert os.WIFSIGNALED(status)
        os.close(c.fd)
        end=time.monotonic()+4
        while time.monotonic()<end:
            seen=[p for p in Path("/proc").glob("[0-9]*/comm") if p.exists() and is_client(p)]
            if not seen:break
            time.sleep(.05)
        check("launcher crash leaves no OpenSSH client",not seen)
        run("status","desk",expect="paired")
        c=Console()
        start=time.monotonic()
        c.start()
        c.wait(b"session time reached",66)
        elapsed=(time.monotonic()-start)
        c.finish(False)
        check("one-minute expiry in %.2f s"%elapsed,59<=elapsed<=65)
        assert "interrupted" in run("history","desk",expect="expired")
        run("revoke","desk")
    check("temporary pin files removed",not list(work.glob("session-*")))
    print("All disposable SSH checks passed.",flush=True)

if __name__=="__main__":
    test()
