package in.sitplanner.dueboard;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.net.Uri;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    static final String LOCAL="https://appassets.androidplatform.net";
    static final String LMS="https://lms.sitpune.edu.in";
    final CookieManager cookies=CookieManager.getInstance();
    FrameLayout root;
    LinearLayout content;
    AppLock lock;
    BottomBar navigation;
    WebView dashboard, portal;
    LinearLayout sheet;
    Documents docs;
    static final long IDLE_MS=15*60*1000L;
    static final long FILE_LIMIT=16L*1024*1024;
    long lastInput;
    final Runnable sessionTimeout=this::checkSession;
    boolean sessionActive;

    void checkSession(){
        if(!sessionActive)return;
        root.removeCallbacks(sessionTimeout);
        long remaining=IDLE_MS-(SystemClock.elapsedRealtime()-lastInput);
        if(remaining>0){
            root.postDelayed(sessionTimeout,remaining);
            return;
        }
        if(portal!=null)closePortal();
        docs.reset(false);
        dashboard.setVisibility(View.INVISIBLE);
        clearSession(()->{
            dashboard.loadUrl(LOCAL+"/index.html");
        });
        notifyUser("Moodle closed after 15 minutes of inactivity.");
    }

    @Override public void onUserInteraction(){
        super.onUserInteraction();
        checkSession();
        lastInput=SystemClock.elapsedRealtime();
    }

    @Override protected void onResume(){
        super.onResume();
        checkSession();
        lock.resume();
    }

    @Override protected void onStop(){
        lock.background();
        super.onStop();
    }

    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(focused && lock!=null)lock.onFocus();
    }

    void clearSession(Runnable finished){
        sessionActive=false;
        root.removeCallbacks(sessionTimeout);
        dashboard.clearCache(true);
        WebStorage.getInstance().deleteOrigin(LMS);
        cookies.removeAllCookies(ignored->{
            cookies.flush();
            if(!isDestroyed())finished.run();
        });
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if(android.os.Build.VERSION.SDK_INT>=33)setRecentsScreenshotEnabled(false);
        root=new FrameLayout(this);
        root.setBackgroundColor(0xffffffff);
        getWindow().setStatusBarColor(0xffffffff);
        getWindow().setNavigationBarColor(0xffffffff);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        root.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        setContentView(root);
        dashboard=new WebView(this);
        dashboard.getSettings().setAllowContentAccess(false);
        dashboard.getSettings().setBlockNetworkLoads(true);
        configureBrowser(dashboard);
        // Only the packaged React UI needs scripts. handle() serves a fixed asset list and CSP.
        dashboard.getSettings().setJavaScriptEnabled(true);
        dashboard.getSettings().setDomStorageEnabled(true);
        dashboard.setWebViewClient(new WebViewClient(){
            @Override public void onPageCommitVisible(WebView view,String url){
                if(url.equals(LOCAL+"/index.html"))view.setVisibility(View.VISIBLE);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest r){
                if(r.isForMainFrame() && isMoodle(r.getUrl())) openPortal(r.getUrl().toString());
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest r){
                return handle(r);
            }
        });
        content=new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        root.addView(content);
        docs=new Documents(this);
        lock=new AppLock(this);
        navigation=new BottomBar(this);
        dashboard.setWebChromeClient(new WebChromeClient(){
            @Override public void onReceivedTitle(WebView view,String title){
                navigation.update(title);
            }
        });
        content.addView(dashboard,new LinearLayout.LayoutParams(-1,0,1));
        content.addView(navigation,new LinearLayout.LayoutParams(-1,navigation.dp(70)));
        // A fresh process starts with a new sign-in, even after the OS killed the previous one.
        clearSession(()->dashboard.loadUrl(LOCAL+"/index.html"));
    }

    void configureBrowser(WebView view){
        WebSettings settings=view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        cookies.setAcceptThirdPartyCookies(view,false);
        view.setWebChromeClient(new WebChromeClient());
    }

    boolean isMoodle(Uri uri){
        return "https".equals(uri.getScheme()) && "lms.sitpune.edu.in".equals(uri.getEncodedAuthority())
            && uri.toString().startsWith(LMS+"/") && !uri.toString().contains("\\");
    }

    void openPortal(String pageUrl){
        if(portal!=null || lock.locked || docs.panel!=null)return;
        if(docs.direct(pageUrl))return;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        lastInput=SystemClock.elapsedRealtime();
        sheet=new LinearLayout(this);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setBackgroundColor(0xffffffff);
        Button back=new Button(this);
        back.setText("←  Return to Dueboard");
        back.setOnClickListener(v->closePortal());
        sheet.addView(back);
        portal=new WebView(this);
        portal.getSettings().setAllowContentAccess(false);
        configureBrowser(portal);
        portal.getSettings().setJavaScriptEnabled(false);
        portal.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
        sessionActive=true;
        checkSession();
        portal.setDownloadListener((url,agent,disposition,mime,size)->docs.fetch(url,URLUtil.guessFileName(url,disposition,mime)));
        portal.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest r){
                if(!isMoodle(r.getUrl()))return empty(403);
                return null;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest r){
                if(isMoodle(r.getUrl()))return r.isForMainFrame() && docs.direct(r.getUrl().toString());
                if(!r.isForMainFrame())return true;
                Toast.makeText(MainActivity.this,"Use your SIT username and password on Moodle.",Toast.LENGTH_LONG).show();
                return true;
            }
        });
        sheet.addView(portal,new LinearLayout.LayoutParams(-1,0,1));
        content.setVisibility(View.GONE);
        root.addView(sheet,1);
        portal.loadUrl(pageUrl);
    }

    void notifyUser(String text){
        runOnUiThread(()->Toast.makeText(this,text,Toast.LENGTH_LONG).show());
    }

    byte[] download(String target)throws IOException{
        HttpsURLConnection conn=(HttpsURLConnection)new URL(target).openConnection();
        try{
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(30000);
            conn.setUseCaches(false);
            String cookie=cookies.getCookie(target);
            if(cookie==null)throw new IOException();
            conn.setRequestProperty("Cookie",cookie);
            if(conn.getResponseCode()!=200 || conn.getContentLengthLong()>FILE_LIMIT)throw new IOException();
            String type=String.valueOf(conn.getContentType()).split(";")[0].trim().toLowerCase(java.util.Locale.ROOT);
            if(type.matches("text/html|application/xhtml[+]xml|application/vnd.android.package-archive|image/svg[+]xml"))throw new IOException();
            try(InputStream input=conn.getInputStream();
                ByteArrayOutputStream output=new ByteArrayOutputStream()){

                byte[] chunk=new byte[32768];
                int n;
                long total=0;
                while((n=input.read(chunk))!=-1){
                    total+=n;
                    if(total>FILE_LIMIT)throw new IOException();
                    output.write(chunk,0,n);
                }
                return output.toByteArray();
            }
        }finally{conn.disconnect();}
    }

    void closePortal(){
        docs.close();
        if(!lock.enabled())getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if(!lock.locked)content.setVisibility(View.VISIBLE);
        cookies.flush();
        root.removeView(sheet);
        sheet.removeView(portal);
        portal.destroy();
        portal=null;
        sheet=null;
    }

    @Override public void onBackPressed(){
        if(lock.locked){moveTaskToBack(true);return;}
        if(docs.panel!=null)docs.close();
        else if(portal!=null)closePortal();
        else dashboard.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(!d)return false;d.dispatchEvent(new Event('cancel'));d.close();return true})()",value->{
            if(!"true".equals(value))moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy(){
        root.removeCallbacks(sessionTimeout);
        if(portal!=null)closePortal();
        docs.destroy();
        lock.destroy();
        content.removeView(dashboard);
        dashboard.destroy();
        super.onDestroy();
    }

    WebResourceResponse response(int status,String mime,InputStream stream){
        java.util.Map<String,String> headers=new java.util.HashMap<>();
        headers.put("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        headers.put("Cache-Control","no-store");
        headers.put("X-Content-Type-Options","nosniff");
        return new WebResourceResponse(mime,"UTF-8",status,status==200?"OK":"Error",headers,stream);
    }
    WebResourceResponse empty(int status){
        return response(status,"text/plain",new ByteArrayInputStream(new byte[0]));
    }

    String header(WebResourceRequest request,String name){
        for(String key:request.getRequestHeaders().keySet()){
            if(key.equalsIgnoreCase(name))return request.getRequestHeaders().get(key);
        }
        return null;
    }

    int palette(int resource, int fallback){
        return android.os.Build.VERSION.SDK_INT >= 31 ? getColor(resource) : fallback;
    }

    String cssColor(int resource){
        return String.format(java.util.Locale.ROOT, "#%06x", getColor(resource) & 0xffffff);
    }

    InputStream dashboardStyles() throws IOException {
        InputStream base=getAssets().open("dashboard.css");
        if(android.os.Build.VERSION.SDK_INT < 31)return base;
        String primary=cssColor(android.R.color.system_accent1_700);
        String light=cssColor(android.R.color.system_accent1_100);
        String dark=cssColor(android.R.color.system_accent1_800);
        String css="\nbody{--blue:"+primary+";--highlight:"+light+";accent-color:var(--blue)}"
            +"body.dark{--blue:"+cssColor(android.R.color.system_accent1_200)+";--highlight:"+dark+"}"
            +"body :is(.bar b,.chosen,.grid button:hover){background:var(--highlight)}"
            +"body .grid .chosen{outline-color:var(--blue)}"
            +"body.dark :is(.primary,.checked,.grid .today),body .primary:hover{background:"+primary+";color:white}";
        return new SequenceInputStream(base,new ByteArrayInputStream(css.getBytes(StandardCharsets.UTF_8)));
    }

    WebResourceResponse handle(WebResourceRequest request){
        String url=request.getUrl().toString();
        if(!url.startsWith(LOCAL+"/") || !"GET".equals(request.getMethod()))return empty(403);
        String path=url.substring(LOCAL.length());
        try {
            if(path.matches("/(index[.]html|dashboard[.]css|favicon[.]svg|(dashboard|inert|sync)[.]js)")){
                String mime=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":
                    path.endsWith(".svg")?"image/svg+xml":"text/html";
                return response(200,mime,path.equals("/dashboard.css") ? dashboardStyles() : getAssets().open(path.substring(1)));
            }
            if(request.isForMainFrame() || !"read".equals(header(request,"X-Dueboard")))return empty(403);
            if(path.equals("/disconnect")){
                CountDownLatch done=new CountDownLatch(1);
                runOnUiThread(()->{
                    if(portal!=null)closePortal();
                    docs.reset(true);
                    clearSession(done::countDown);
                });
                return empty(done.await(5,TimeUnit.SECONDS)?200:503);
            }
            if(!path.startsWith("/read/"))return empty(403);
            return read(path.substring(5),header(request,"X-Moodle-Key"));
        }catch(Exception e){return empty(503);}
    }

    WebResourceResponse read(String path,String key)throws IOException{
        boolean courses=path.matches("/courses[?]offset=[0-9]{1,6}");
        String body=null;
        if(courses){
            if(key==null || !key.matches("[a-zA-Z0-9]{1,64}"))return empty(403);
            int offset=Integer.parseInt(path.substring(path.indexOf('=')+1));
            String method="core_course_get_enrolled_courses_by_timeline_classification";
            path="/lib/ajax/service.php?sesskey="+key+"&info="+method;
            body="[{\"index\":0,\"methodname\":\""+method+"\",\"args\":{\"classification\":\"allincludinghidden\",\"limit\":50,\"offset\":"+offset+",\"sort\":\"fullname\"}}]";
        }else if(!path.equals("/my/courses.php") &&
                !path.matches("/(course/view|mod/assign/(index|view))[.]php[?]id=[1-9][0-9]*"))return empty(403);
        String target=LMS+path;
        String cookie=cookies.getCookie(target);
        if(cookie==null)return empty(401);
        HttpsURLConnection conn=(HttpsURLConnection)new URL(target).openConnection();
        try{
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Cookie",cookie);
            if(body!=null){
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=conn.getOutputStream()){out.write(body.getBytes(StandardCharsets.UTF_8));}
            }
            int status=conn.getResponseCode();
            if(status==401 || (status/100==3 && path.equals("/my/courses.php")))return empty(401);
            if(status!=200)return empty(status>=500?503:403);
            String mime=conn.getContentType().split(";")[0].trim();
            if(!mime.matches(courses?"application/json|text/json|text/javascript":"text/html|application/xhtml[+]xml"))return empty(502);
            int limit=(courses?4:8)*1024*1024;
            try(InputStream input=conn.getInputStream()){
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                byte[] chunk=new byte[16384];
                int n;
                while((n=input.read(chunk))!=-1){
                    if(bytes.size()+n>limit)return empty(413);
                    bytes.write(chunk,0,n);
                }
                return response(200,mime,new ByteArrayInputStream(bytes.toByteArray()));
            }
        }finally{conn.disconnect();}
    }
}
