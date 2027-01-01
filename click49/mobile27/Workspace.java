package dev.agentlink.workspace;
import android.app.Activity;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.TextView;
import android.webkit.*;
import java.io.*;

public final class Workspace extends Activity {
 private volatile Process child;
 private volatile boolean closing;
 private WebView web;
 private TextView status;
 private void failed(){
  if(closing)return;
  status.setText("连接未建立。请检查网络，点此重新打开。");
  status.setOnClickListener(v->recreate());setContentView(status);
 }
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  status=new TextView(this);status.setGravity(Gravity.CENTER);status.setText("正在打开设备中心…");setContentView(status);
  new Thread(()->{
   Process p=null;
   try{
    ProcessBuilder b=new ProcessBuilder(getApplicationInfo().nativeLibraryDir+"/liblinkhost.so","host","open");
    b.directory(getFilesDir());
    b.environment().put("HOME",getFilesDir().getAbsolutePath());
    b.environment().put("TMPDIR",getCacheDir().getAbsolutePath());
    b.environment().put("AGENT_LINK_HOST_HOME",getFilesDir().getAbsolutePath()+"/host");
    b.redirectError(new File("/dev/null"));
    p=b.start();child=p;
    if(closing)return;
    String local=new BufferedReader(new InputStreamReader(p.getInputStream(),"UTF-8")).readLine();
    if(local==null||!local.matches("http://127[.]0[.]0[.]1:[0-9]{4,5}/#[a-f0-9]{64}"))throw new IOException();
    runOnUiThread(()->{if(!closing)mount(local);});
    p.waitFor();
   }catch(Exception ignored){}finally{
    if(p!=null)p.destroy();
    runOnUiThread(this::failed);
   }
  },"link-host").start();
 }
 private void mount(String local){
  final String origin=local.substring(0,local.indexOf("/#"))+"/";
  web=new WebView(this);
  WebSettings s=web.getSettings();
  s.setJavaScriptEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);
  s.setCacheMode(WebSettings.LOAD_NO_CACHE);s.setSaveFormData(false);
  s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  CookieManager.getInstance().setAcceptCookie(false);
  web.setWebViewClient(new WebViewClient(){
   public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
   public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
    if(r.getUrl().toString().startsWith(origin))return null;
    return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
   }
   public void onPageFinished(WebView v,String u){v.clearHistory();}
  });
  setContentView(web);web.loadUrl(local);
 }
 @Override public void onBackPressed(){
  if(web==null){finish();return;}
  web.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(d){d.close();return true}if(!document.body.classList.contains('devices25')){document.getElementById('center19').click();return true}return false})()",r->{if("false".equals(r))moveTaskToBack(true);});
 }
 @Override protected void onDestroy(){
  closing=true;
  if(child!=null)child.destroy();
  if(web!=null){web.stopLoading();web.destroy();}
  super.onDestroy();
 }
}
