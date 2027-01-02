// CI only. A fixed test surface, no user accounts or arbitrary inputs.
using System;
using System.Windows.Forms;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Threading.Tasks;
class TestScreen : AxHost {
 internal TestScreen():base("A0C63C30-F08D-4AB4-907C-34905D770C7D"){Dock=DockStyle.Fill;}
 [DllImport("user32.dll")] static extern IntPtr ChildWindowFromPoint(IntPtr parent,Point p);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,int message,int flags,int data);
 [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent,IntPtr child);
 [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 static readonly bool hour=Environment.GetEnvironmentVariable("AL_HOUR28")=="1";
 readonly System.Diagnostics.Stopwatch held=new System.Diagnostics.Stopwatch();
 int changes,lastReport,lastChange,prior;
 int samples;int phase;bool interrupted;
 void Sample(){
  var point=new Point(210,155);
  var h=Handle;
  for(int i=0;i<10;i++){
   var next=ChildWindowFromPoint(h,point);if(next==IntPtr.Zero||next==h)break;h=next;
  }
  if(!IsChild(Handle,h))return;
  using(var bitmap=new Bitmap(900,640)){
   using(var g=Graphics.FromImage(bitmap)){
    var dc=g.GetHdc();try{PrintWindow(h,dc,2);}finally{g.ReleaseHdc(dc);}
   }
   Color px=bitmap.GetPixel(180,145);
   if(hour&&phase==1){
    int now=(int)held.Elapsed.TotalSeconds;
    int state=px.G>135&&px.R<40?1:px.R>150&&px.G<90&&px.B>85?2:0;
    if(state!=0&&state!=prior){changes++;lastChange=now;prior=state;}
    if(now-lastChange>60)throw new InvalidOperationException("Stalled desktop");
    if(now>=lastReport+60){lastReport=now;Console.WriteLine("LINK28 live seconds "+now+" transitions "+changes);}
    if(now<3600||changes<220||state!=1)return;
    Console.WriteLine("LINK28 final input at "+now+" seconds transitions "+changes);
   }
   if(samples++%15==0)Console.WriteLine("LINK26 surface "+px);
   var target=new int[,]{{54,75,219},{0,172,144},{242,164,42}};
   if(interrupted){target[0,0]=121;target[0,1]=63;target[0,2]=192;}
   if(Math.Abs(px.R-target[phase,0])+Math.Abs(px.G-target[phase,1])+Math.Abs(px.B-target[phase,2])>45)return;
   Console.WriteLine("LINK23 frame "+phase+" "+px);
   if(hour&&phase==0)held.Start();
   if(!hour&&!interrupted){interrupted=true;Console.WriteLine("LINK26 interrupt");return;}
   int pos=(155<<16)+210;
   if(phase==0){PostMessage(h,512,0,pos);PostMessage(h,513,1,pos);PostMessage(h,514,0,pos);}
   if(phase==1){PostMessage(h,256,75,0x250001);PostMessage(h,257,75,unchecked((int)0xc0250001));}
   phase++;
  }
 }
 [STAThread] static int Main(string[] args){
  if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true"||Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted"||Environment.GetEnvironmentVariable("AL_WORKSPACE23")!="1")return 2;
  int port=int.Parse(args[0]);if(port<1024||port>65535)return 3;
  var cert=new X509Certificate2(args[1]);
  var bc=cert.Extensions["2.5.29.19"] as X509BasicConstraintsExtension;
  if(cert.Subject!="CN=127.0.0.1"||cert.Issuer!=cert.Subject||bc==null||bc.CertificateAuthority||cert.NotAfter>DateTime.Now.AddHours(25))return 4;
  // The synthetic service has no CA. Refuse all other certificates.
  // Pinned non-CA localhost leaf, discarded with this single-use hosted VM.
  var store=new X509Store(StoreName.Root,StoreLocation.LocalMachine);
  store.Open(OpenFlags.ReadWrite);
  if(store.Certificates.Contains(cert))return 5;
  var v=new TestScreen();
  using(var form=new Form(){ClientSize=new Size(900,640),ShowInTaskbar=false}){
   form.Controls.Add(v);
   form.Shown+=async(o,e)=>{
    try{
     dynamic client=v.GetOcx();
     int lost=0;bool resumed=false;
     DateTime connectedAt=DateTime.MaxValue;
     Action connected=()=>{connectedAt=DateTime.UtcNow;Console.WriteLine("LINK26 connection event");};
     Action<int> mount=localPort=>{
     client.Server="127.0.0.1";client.DesktopWidth=900;client.DesktopHeight=640;client.ColorDepth=32;
     dynamic a=client.AdvancedSettings8;
     if(resumed&&Environment.GetEnvironmentVariable("AL_WEAK31")=="1"){
       client.DesktopWidth=960;client.DesktopHeight=600;client.ColorDepth=16;
       a.PerformanceFlags=15;
       Console.WriteLine("LINK31 constrained reconnect request 960x600 color depth 16");
     }
     a.RDPPort=localPort;a.EnableCredSspSupport=true;
     a.AuthenticationLevel=1;
     a.RedirectDrives=false;a.RedirectPrinters=false;a.RedirectPorts=false;a.RedirectSmartCards=false;a.RedirectClipboard=false;a.SmartSizing=true;a.EnableAutoReconnect=false;a.BitmapPersistence=0;
     try{a.NetworkConnectionType=(uint)7;client.AdvancedSettings9.BandwidthDetection=true;Console.WriteLine("LINK23 bandwidth detection requested");}catch{Console.WriteLine("LINK23 bandwidth unavailable");}
     ComEventsHelper.Combine(v.GetOcx(),new Guid("336D5562-EFA8-482E-8CB3-C5C0FC7A7DB6"),2,connected);
     Action<int> disconnected=code=>{lost=code;Console.WriteLine("LINK23 disconnected "+code);};
     Action login=()=>Console.WriteLine("LINK26 login event");
     ComEventsHelper.Combine(v.GetOcx(),new Guid("336D5562-EFA8-482E-8CB3-C5C0FC7A7DB6"),3,login);
     ComEventsHelper.Combine(v.GetOcx(),new Guid("336D5562-EFA8-482E-8CB3-C5C0FC7A7DB6"),4,disconnected);
     Console.WriteLine("LINK23 connecting");
     client.Connect();v.Focus();
     };
     mount(port);
     for(int i=0;i<(hour?13200:1440)&&v.phase<3;i++){
      await Task.Delay(300);
      if(hour&&lost!=0)return;
      if(i%200==0)Console.WriteLine("LINK23 state "+client.Connected+" phase "+v.phase+" login "+client.ExtendedDisconnectReason);
      if(v.interrupted&&!resumed){
        if(lost==0)continue;
        if((lost!=2308&&lost!=264)||(int)client.ExtendedDisconnectReason!=0)return;
        connectedAt=DateTime.MaxValue;
        Console.WriteLine("LINK26 redial");
        int next=int.Parse(await Task.Run(()=>Console.ReadLine()));
        if(next<1024||next>65535)return;
        resumed=true;
        form.Controls.Remove(v);v.Dispose();
        v=new TestScreen();v.interrupted=true;form.Controls.Add(v);v.CreateControl();
        client=v.GetOcx();mount(next);
      }else if(client.Connected==1&&(DateTime.UtcNow-connectedAt).TotalSeconds>=5){
        if(v.phase==0){form.Activate();v.Focus();}
        if(resumed && v.phase==1 && (DateTime.UtcNow-connectedAt).TotalSeconds<(Environment.GetEnvironmentVariable("AL_RELAY27")=="1"?35:305))continue;
        if(resumed && v.phase==1)Console.WriteLine("LINK27 hold seconds "+(int)(DateTime.UtcNow-connectedAt).TotalSeconds);
        if(!hour||v.phase!=1||i%5==0)v.Sample();
      }
     }
     if(client.Connected!=0)client.Disconnect();
    }catch(Exception err){Console.WriteLine("LINK23 viewer "+err.GetType().Name+" "+err.HResult);}
    finally{form.Close();}
   };
   try{Console.WriteLine("LINK23 leaf preparation");store.Add(cert);Console.WriteLine("LINK23 mounting client");Application.Run(form);}finally{store.Remove(cert);store.Close();}
   return v.phase==3?0:6;
  }
 }
}
