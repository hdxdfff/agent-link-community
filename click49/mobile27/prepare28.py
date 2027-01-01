"""Build-only Android RDP adapter. Keep the shared module cache immutable."""
import json,subprocess as sp,sys,shutil
from pathlib import Path
work=Path(sys.argv[1]).resolve()
version="v1.0.6-0.20260709183620-5b081feb69ef"
mod="github.com/rcarmo/go-rdp"
dep=json.loads(sp.check_output(["go","mod","download","-json",mod+"@"+version]))
if dep["Sum"]!="h1:hYPPOf+BSx6hj+SRCxD1WDQKP1WrMz6v0g/P04/ZyK4=":raise SystemExit("RDP source mismatch")
stage=work/"rdp28"
shutil.copytree(dep["Dir"],stage,dirs_exist_ok=True,copy_function=shutil.copyfile)
for folder in [stage, *stage.rglob("*")]:
 if folder.is_dir():folder.chmod(0o700)
def replace(name,needle,new):
 p=stage/name
 s=p.read_text()
 if s.count(needle)!=1:raise ValueError(name)
 p.write_text(s.replace(needle,new))
# Replace hostname matching (the target is an ephemeral loopback tunnel)
# with mandatory verification against an explicitly approved leaf fingerprint.
for name in ['tls','nla']:
 replace('internal/rdp/'+name+'.go','tlsConn := tls.Client(c.conn, tlsConfig)','''if VerifyLinkLeaf==nil{return fmt.Errorf("missing device verifier")}
 tlsConfig = &tls.Config{MinVersion:tls.VersionTLS12,InsecureSkipVerify:true,VerifyConnection:VerifyLinkLeaf}
 tlsConn := tls.Client(c.conn, tlsConfig)''')
replace('internal/rdp/connect.go','c.selectedProtocol = selectedProto','''if !selectedProto.IsSSL()&&!selectedProto.IsHybrid(){return ErrUnsupportedRequestedProtocol}
 if c.useNLA&&!selectedProto.IsHybrid(){return ErrUnsupportedRequestedProtocol}
 c.selectedProtocol = selectedProto''')
(stage/'internal/rdp/pin28.go').write_text('package rdp\nimport "crypto/tls"\nvar VerifyLinkLeaf func(tls.ConnectionState)error\nfunc(c *Client) RefreshLink()error{return c.sendRefreshRect()}\n')
(stage/'pkg/rdp/pin28.go').write_text('''package rdp
import("crypto/tls";i "github.com/rcarmo/go-rdp/internal/rdp"; codec "github.com/rcarmo/go-rdp/internal/codec")
func Pin(f func(tls.ConnectionState)error){i.VerifyLinkLeaf=f}
var Decode=codec.ProcessBitmap
''')
replace("internal/rdp/capabilities_exchange.go","pdu.NewBitmapCodecsWithRFXCapabilitySet()","pdu.NewBitmapCodecsCapabilitySet()")
mf="-modfile="+str(work/'build.mod')
sp.run(['go','mod','edit',mf,'-require',mod+'@'+version,'-replace',mod+'='+str(stage)],check=True)
(work/'rdp-overlay.json').write_text(json.dumps({'Replace':{str(Path.cwd()/'viewer28_android.go'):str(Path('mobile27/viewer28.go.txt').resolve())}}))
replace("internal/rdp/connect.go","clientUserDataSet := pdu.NewClientUserDataSet",'c.channels=[]string{"cliprdr"};clientUserDataSet := pdu.NewClientUserDataSet')
# MS-RDPBCGR 2.2.9.1.2.1: length includes the output header and PER bytes.
replace("internal/protocol/fastpath/receive.go","if length1&0x80 == 0x80 {","header:=uint16(2);if length1&0x80 == 0x80 { header++")
replace("internal/protocol/fastpath/receive.go","if len(pdu.Data) != 0 {","if length<=header{return io.ErrUnexpectedEOF};length-=header;if cap(pdu.Data)>=int(length) {")
replace("internal/rdp/get_update.go",'if channelID == c.channelIDMap["rail"] {','if channelID == c.channelIDMap["cliprdr"] {return nil,nil};if channelID == c.channelIDMap["rail"] {')
