package dev.agentlink.workspace;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import java.lang.Process;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.*;

// The port is delivered by the private Host pipe, never a URL, intent or JS bridge.
final class Desktop {
 final String id;
 private final Workspace activity;
 private final String binding;
 private final Dialog frame;
 private final TextView status;
 private final Surface surface;
 private final Handler main=new Handler(Looper.getMainLooper());
 private final ExecutorService input=Executors.newSingleThreadExecutor();
 private final Rect viewport31=new Rect(0,0,1024,768);
 private final Bitmap bitmap=Bitmap.createBitmap(1024,768,Bitmap.Config.ARGB_8888);
 private volatile boolean closed;
 private volatile int generation;
 private volatile Process process;
 private volatile DataOutputStream command;
 private volatile boolean confirmed,received,waiting;
 private volatile boolean awaitingFrame;
 private int pathEpoch;
 private int retries;
 private boolean paused31, deferred31;
 private long started;
 private AlertDialog prompt;
 private boolean usingNLA;
 Desktop(Workspace activity,String id,String binding){
  this.id=id;this.binding=binding;this.activity=activity;
  frame=new Dialog(activity,android.R.style.Theme_Material_NoActionBar_Fullscreen);
  frame.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE|WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  frame.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
  LinearLayout layout=new LinearLayout(activity);layout.setOrientation(LinearLayout.VERTICAL);
  layout.setBackgroundColor(Color.BLACK);
  LinearLayout bar=new LinearLayout(activity);bar.setGravity(Gravity.CENTER_VERTICAL);
  status=new TextView(activity);status.setTextColor(Color.WHITE);status.setTextSize(14);status.setPadding(18,4,4,4);
  bar.addView(status,new LinearLayout.LayoutParams(0,-2,1));
  surface=new Surface();
  add(bar,"键盘",v->{surface.requestFocus();activity.getSystemService(InputMethodManager.class).showSoftInput(surface,0);});
  add(bar,"右击",v->surface.rightClick());
  add(bar,"断开",v->close());
  layout.addView(bar);layout.addView(surface,new LinearLayout.LayoutParams(-1,0,1));
  frame.setOnKeyListener((d,k,e)->{
   if(!received||k==KeyEvent.KEYCODE_BACK||k==KeyEvent.KEYCODE_VOLUME_UP||k==KeyEvent.KEYCODE_VOLUME_DOWN)return false;
   if(e.getAction()==KeyEvent.ACTION_DOWN)return surface.onKeyDown(k,e);
   return false;
  });
  frame.setContentView(layout);frame.setOnCancelListener(d->close());
 }
 void add(LinearLayout bar,String name,View.OnClickListener f){
  Button b=new Button(activity, null,android.R.attr.borderlessButtonStyle);
  b.setText(name);b.setMinWidth(0);b.setMinimumWidth(0);b.setOnClickListener(f);bar.addView(b);
 }
 void start(int port){
  frame.show();status.setText("等待登录");
  login(port);
 }
 private void login(int port){
  if(port<1024||port>65535){close();return;}
  LinearLayout fields=new LinearLayout(activity);fields.setOrientation(LinearLayout.VERTICAL);
  fields.setPadding(44,16,44,0);
  EditText name=new EditText(activity),pass=new EditText(activity);
  for(EditText t:new EditText[]{name,pass}){
   t.setSingleLine(true);t.setSaveEnabled(false);t.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
   t.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);fields.addView(t);
  }
  name.setHint("远端用户名");pass.setHint("远端密码");
  pass.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
  prompt=new AlertDialog.Builder(activity).setTitle("登录远程桌面")
    .setMessage("需要网络级认证时输入系统账号。已配置交互登录的主机可留空。请在 40 秒内连接。")
    .setView(fields).setPositiveButton("连接",null).setNegativeButton("取消",(d,i)->close())
    .setOnCancelListener(d->close()).create();
  prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  prompt.show();
  prompt.getButton(DialogInterface.BUTTON_POSITIVE).setOnClickListener(v->{
   if((name.length()==0)!=(pass.length()==0)||name.length()>240||pass.length()>480){pass.setError("请同时填写用户名和密码，或都留空");return;}
   usingNLA=name.length()>0;
   byte[] u=name.getText().toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
   byte[] p=pass.getText().toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
   pass.getText().clear();name.getText().clear();prompt.dismiss();connect(port,u,p);
  });
 }
 private boolean current(int g){return !closed&&generation==g;}
 private void connect(int port,byte[] u,byte[] p){
  int g=++generation;awaitingFrame=false;confirmed=false;received=false;waiting=false;
  final boolean compact=retries>0;
  surface.release();
  synchronized(bitmap){
   viewport31.set(0,0,compact?800:1024,compact?600:768);
   bitmap.eraseColor(Color.BLACK);
  }
  surface.invalidate();status.setText("正在验证主机");
  new Thread(()->{
   Process proc=null;
   try{
    ProcessBuilder b=new ProcessBuilder(activity.getApplicationInfo().nativeLibraryDir+"/liblinkhost.so","--link-display28");
    b.directory(activity.getFilesDir());b.redirectError(new File("/dev/null"));
    proc=b.start();process=proc;
    if(!current(g))return;
    DataOutputStream tx=new DataOutputStream(proc.getOutputStream());
    DataInputStream rx=new DataInputStream(new BufferedInputStream(proc.getInputStream()));
    tx.writeShort(port);tx.writeByte(compact?1:0);tx.writeShort(u.length);tx.writeShort(p.length);tx.write(u);tx.write(p);tx.flush();
    Arrays.fill(p,(byte)0);Arrays.fill(u,(byte)0);
    if(rx.readUnsignedByte()!=1)throw new IOException();
    byte[] digest=new byte[32];rx.readFully(digest);
    StringBuilder pin=new StringBuilder();for(byte octet:digest)pin.append(String.format("%02X",octet&255));
    CountDownLatch auth=new CountDownLatch(1);
    main.post(()->verify(g,pin.toString(),auth));
    if(!auth.await(25,TimeUnit.SECONDS)||!current(g)||!confirmed)return;
    tx.writeByte(1);tx.flush();
    if(rx.readUnsignedByte()!=2)throw new IOException();
    command=tx;
    main.post(()->{if(current(g)){status.setText("等待画面");surface.requestFocus();}});
    byte[] chunk=new byte[65536];
    java.nio.IntBuffer words=java.nio.ByteBuffer.wrap(chunk).asIntBuffer();
    int[] pixels=new int[1024*768];
    while(current(g)){
     if(rx.readUnsignedByte()!=3)throw new IOException();
     int x=rx.readUnsignedShort(),y=rx.readUnsignedShort(),w=rx.readUnsignedShort(),h=rx.readUnsignedShort();
     if(w==0||h==0||x+w>1024||y+h>768)throw new IOException();
     for(int offset=0;offset<w*h;){
      int n=Math.min(words.capacity(),w*h-offset);
      rx.readFully(chunk,0,n*4);
      words.rewind();words.get(pixels,offset,n);offset+=n;
     }
     synchronized(bitmap){
      if(!current(g))return;
      if(x+w>viewport31.right||y+h>viewport31.bottom)viewport31.set(0,0,1024,768);
      bitmap.setPixels(pixels,0,w,x,y,w,h);
     }
     if(!received){
      received=true;started=SystemClock.elapsedRealtime();
      main.post(()->{if(current(g)){status.setText("已连接");surface.setContentDescription("远程桌面画面");}});
     }
     if(awaitingFrame){
      awaitingFrame=false;
      main.post(()->{if(current(g)&&!awaitingFrame&&command!=null)status.setText("已连接");});
     }
     surface.postInvalidateOnAnimation();
    }
   }catch(Exception ignored){}finally{
    Arrays.fill(p,(byte)0);Arrays.fill(u,(byte)0);
    if(proc!=null)proc.destroy();
    main.post(()->{if(current(g)){command=null;lost();}});
   }
  },"link-display").start();
 }
 private void verify(int g,String pin,CountDownLatch gate){
  if(!current(g)){gate.countDown();return;}
  SharedPreferences saved=activity.getSharedPreferences("rdp-pins",Context.MODE_PRIVATE);
  String old=saved.getString(binding,null);
  if(old!=null&&old.equals(pin)){confirmed=true;gate.countDown();return;}
  String text="请与主机所有者核对 SHA-256 指纹。\n\n"+pin.replaceAll("(.{8})","$1 ");
  prompt=new AlertDialog.Builder(activity).setTitle(old==null?"核对桌面证书":"桌面证书已变化")
   .setMessage(text).setPositiveButton(old==null?"已核对":"核对并更换",(d,i)->{
    if(current(g)){saved.edit().putString(binding,pin).apply();confirmed=true;}gate.countDown();
   }).setNegativeButton("取消",(d,i)->{gate.countDown();close();})
   .setOnCancelListener(d->{gate.countDown();close();}).create();
  prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  prompt.show();
 }
 void pause31(){
  paused31=true;surface.release();
 }
 void foreground31(){
  if(!paused31||closed)return;
  paused31=false;
  if(received&&command!=null)changedNetwork();
  else if(deferred31&&!waiting&&received&&confirmed&&retries<3){deferred31=false;schedule();}
 }
 void changedNetwork(){
  if(paused31)return;
  if(!closed&&received&&command!=null){
   awaitingFrame=true;
   status.setText("切网，等待新画面");
   int g=generation,epoch=++pathEpoch;
   // Ask for a full redraw. Only the decoder can confirm the new path.
   send();
   main.postDelayed(()->{
    if(current(g)&&epoch==pathEpoch&&awaitingFrame&&command!=null&&process!=null){
     status.setText("原连接无响应");process.destroy();
    }
   },10000);
  }
 }
 void lost(){
  surface.release();
  if(closed)return;
  if(prompt!=null)prompt.dismiss();
  if(!received||!confirmed||(!awaitingFrame&&SystemClock.elapsedRealtime()-started<5000)){
   status.setText("连接结束，请断开后重试");return;
  }
  schedule();
 }
 void schedule(){
  if(paused31){waiting=false;deferred31=true;return;}
  if(closed||retries>=3||!activity.hasWindowFocus()&&!frame.isShowing()){
   status.setText("连接已断开");return;
  }
  int delay=new int[]{2000,7000,16000}[retries++];
  waiting=true;status.setText("正在重连 "+retries+"/3");
  main.postDelayed(()->{if(!closed&&!paused31&&waiting&&frame.getWindow().getDecorView().hasWindowFocus())activity.command("RETRY28 "+id);
    else if(!closed){waiting=false;deferred31=paused31;status.setText("重连已暂停");}},delay);
 }
 void resume(int port){
  if(closed||!waiting)return;
  waiting=false;
  if(port<0){schedule();return;}
  if(port<1024||port>65535){status.setText("连接已结束");return;}
  if(usingNLA)login(port);else connect(port,new byte[0],new byte[0]);
 }
 void close(){
  if(closed)return;closed=true;generation++;
  main.removeCallbacksAndMessages(null);
  Process p=process;if(p!=null)p.destroy();
  input.shutdownNow();
  if(prompt!=null)prompt.dismiss();
  frame.dismiss();activity.command("CLOSE28 "+id);
 }
 void send(byte... msg){
  final DataOutputStream c=command;final int g=generation;
  if(c==null||closed||!received)return;
  input.execute(()->{if(current(g))try{c.writeByte(msg.length);c.write(msg);c.flush();}catch(IOException ignored){}});
 }
 final class Surface extends View {
  private final RectF dst=new RectF();
  private final Paint paint=new Paint(Paint.FILTER_BITMAP_FLAG);
  int x=512,y=384;
  float zoom=1,cx,cy,span;
  boolean multi,drag;
  void fit(float scale,float x,float y){
   zoom=Math.max(1,Math.min(scale,4));
   float f=zoom*Math.min(getWidth()/1024f,getHeight()/768f);
   float w=1024*f,h=768*f;
   float left=w<=getWidth()?(getWidth()-w)/2:Math.max(getWidth()-w,Math.min(0,x));
   float top=h<=getHeight()?(getHeight()-h)/2:Math.max(getHeight()-h,Math.min(0,y));
   dst.set(left,top,left+w,top+h);postInvalidateOnAnimation();
  }
  void release(){
   if(drag)pointer(0x1000);
   drag=down=multi=false;span=0;
  }
  @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
   release();fit(1,0,0);
  }
  @Override public void onWindowFocusChanged(boolean focus){
   super.onWindowFocusChanged(focus);if(!focus)release();
  }
  Surface(){super(activity);setFocusableInTouchMode(true);}
  @Override protected void onDraw(Canvas c){
   synchronized(bitmap){c.drawBitmap(bitmap,viewport31,dst,paint);}
  }
  void pointer(int f){
   int px,py;
   synchronized(bitmap){px=x*viewport31.width()/1024;py=y*viewport31.height()/768;}
   send((byte)32,(byte)f,(byte)(f>>8),(byte)px,(byte)(px>>8),(byte)py,(byte)(py>>8));
  }
  void rightClick(){pointer(0xa000);pointer(0x2000);}
  boolean down;
  @Override public boolean onTouchEvent(MotionEvent e){
   int a=e.getActionMasked();
   if(a==MotionEvent.ACTION_CANCEL){release();return true;}
   if(a==MotionEvent.ACTION_DOWN){
    release();
    if(!dst.contains(e.getX(),e.getY()))return false;
    requestFocus();down=true;
   }
   if(!down)return false;
   // A second finger is a local zoom/pan gesture. Do not send a press
   // before a tap is confirmed or the drag crosses touch slop.
   if(e.getPointerCount()>1){
    if(drag){pointer(0x1000);drag=false;}
    multi=true;
    float mx=(e.getX(0)+e.getX(1))/2,my=(e.getY(0)+e.getY(1))/2;
    float d=(float)Math.hypot(e.getX(0)-e.getX(1),e.getY(0)-e.getY(1));
    if(a==MotionEvent.ACTION_MOVE&&span>1&&d>1){
     float z=Math.max(1,Math.min(4,zoom*d/span));
     fit(z,mx-(cx-dst.left)*z/zoom,my-(cy-dst.top)*z/zoom);
    }
    cx=mx;cy=my;span=a==MotionEvent.ACTION_POINTER_UP?0:d;
    return true;
   }
   if(multi){if(a==MotionEvent.ACTION_UP)release();return true;}
   if(a==MotionEvent.ACTION_MOVE&&!drag){
    if(Math.hypot(e.getX()-cx,e.getY()-cy)<ViewConfiguration.get(activity).getScaledTouchSlop())return true;
    pointer(0x0800);pointer(0x9000);drag=true;
   }
   if(a==MotionEvent.ACTION_DOWN){cx=e.getX();cy=e.getY();}
   x=Math.min(1023,Math.max(0,(int)((e.getX()-dst.left)*1024/dst.width())));
   y=Math.min(767,Math.max(0,(int)((e.getY()-dst.top)*768/dst.height())));
   if(a==MotionEvent.ACTION_MOVE)pointer(0x0800);
   if(a==MotionEvent.ACTION_UP){
    pointer(0x0800);
    if(!drag){pointer(0x9000);drag=true;}
    release();
   }
   return true;
  }
  void scan(int code){send((byte)0,(byte)code);send((byte)1,(byte)code);}
  boolean letter(int c){
   int n="qwertyuiopasdfghjklzxcvbnm".indexOf(c);
   if(n<0)return false;
   scan(n<10?16+n:n<19?30+n-10:44+n-19);
   return true;
  }
  @Override public boolean onKeyPreIme(int k,KeyEvent e){
   if(k>=KeyEvent.KEYCODE_A&&k<=KeyEvent.KEYCODE_Z&&!e.isShiftPressed()&&!e.isCtrlPressed()&&!e.isAltPressed()){
    if(e.getAction()==KeyEvent.ACTION_DOWN)letter('a'+k-KeyEvent.KEYCODE_A);
    return true;
   }
   return super.onKeyPreIme(k,e);
  }
  void text(CharSequence s){for(int i=0;i<Math.min(256,s.length());i++){
   char c=s.charAt(i);if(letter(c))continue;if(c=='\n'){scan(28);continue;}
   send((byte)128,(byte)c,(byte)(c>>8));send((byte)129,(byte)c,(byte)(c>>8));
  }}
  @Override public boolean onCheckIsTextEditor(){return true;}
  @Override public InputConnection onCreateInputConnection(EditorInfo info){
   info.inputType=InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
   info.imeOptions=EditorInfo.IME_FLAG_NO_EXTRACT_UI|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING|EditorInfo.IME_ACTION_NONE;
   return new BaseInputConnection(this,false){
    @Override public boolean commitText(CharSequence s,int pos){text(s);return true;}
    @Override public boolean deleteSurroundingText(int a,int b){for(int i=0;i<Math.min(100,a);i++)scan(14);return true;}
   };
  }
  @Override public boolean onKeyDown(int key,KeyEvent e){
   if(e.getScanCode()>0&&e.getScanCode()<89){scan(e.getScanCode());return true;}
   if(letter(e.getUnicodeChar()))return true;
   if(key==KeyEvent.KEYCODE_ENTER){scan(28);return true;}
   if(key==KeyEvent.KEYCODE_DEL){scan(14);return true;}
   int c=e.getUnicodeChar();if(c>0){text(new String(Character.toChars(c)));return true;}
   return super.onKeyDown(key,e);
  }
 }
}
