package in.sitplanner.dueboard;

import android.content.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.zip.*;

final class Documents {
    final MainActivity app;
    final Vault vault;
    final ExecutorService jobs=Executors.newSingleThreadExecutor();
    LinearLayout panel;
    volatile int epoch;
    ServiceConnection renderer;
    final Handler ui=new Handler(Looper.getMainLooper());
    void release(){
        ui.removeCallbacksAndMessages(null);
        if(renderer!=null){app.unbindService(renderer);renderer=null;}
    }
    final SharedPreferences prefs;
    Documents(MainActivity a){
        app=a;
        vault=new Vault(a);
        prefs=a.getSharedPreferences("privacy",0);
        // Preserve files explicitly saved before the switch existed.
        if(!prefs.contains("offline")){
            String[] files=vault.dir.list();
            prefs.edit().putBoolean("offline",files!=null && files.length>0).apply();
        }
        if(prefs.getBoolean("erasePending",false))eraseFiles();
    }
    boolean enabled(){return app.lock.enabled() && prefs.getBoolean("offline",false);}
    void eraseFiles(){
        jobs.execute(()->{
            try{
                vault.clear();
                prefs.edit().remove("erasePending").commit();
            }catch(Exception e){app.notifyUser("Offline deletion failed. Restart Dueboard to retry.");}
        });
    }
    void disableStorage(){
        prefs.edit().putBoolean("offline",false).putBoolean("erasePending",true).apply();
        ReaderProvider.revoke(app);
        eraseFiles();
    }
    static String validate(Vault.Item f)throws IOException{
        byte[] data=f.bytes;
        String name=f.name.toLowerCase(Locale.ROOT);
        if(data.length<8 || data.length>MainActivity.FILE_LIMIT || name.length()>220 ||
            name.matches("(?s).*[\\\\/\\p{Cc}\\p{Cf}].*"))throw new IOException();
        if(name.endsWith(".pdf") && new String(data,0,5,"US-ASCII").equals("%PDF-") &&
            new String(data,Math.max(0,data.length-1024),Math.min(data.length,1024),"US-ASCII").contains("%%EOF"))
            return "application/pdf";
        String part,kind;
        if(name.endsWith(".docx")){part="word/document.xml";kind="wordprocessingml.document";}
        else if(name.endsWith(".pptx")){part="ppt/presentation.xml";kind="presentationml.presentation";}
        else if(name.endsWith(".xlsx")){part="xl/workbook.xml";kind="spreadsheetml.sheet";}
        else throw new IOException();
        boolean main=false,types=false;
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(data))){
            byte[] buffer=new byte[8192];
            int size=0,count=0;
            ZipEntry entry;
            while((entry=zip.getNextEntry())!=null){
                String p=entry.getName().toLowerCase(Locale.ROOT);
                if(++count>3000 || p.startsWith("/") || p.contains("..") || p.contains("\\") ||
                    p.contains("vbaproject") || p.contains("activex/") || p.contains("embeddings/") ||
                    !p.matches(".*(\\/|\\.(xml|rels|png|jpe?g|gif|bmp|emf|wmf|tiff?|webp|odttf))"))throw new IOException();
                main|=p.equals(part);types|=p.equals("[content_types].xml");
                int n;
                while((n=zip.read(buffer))!=-1)if((size+=n)>64*1024*1024)throw new IOException();
            }
        }
        if(!main || !types)throw new IOException();
        return "application/vnd.openxmlformats-officedocument."+kind;
    }
    boolean direct(String url){
        String path=Uri.parse(url).getPath();
        if(path==null || !path.toLowerCase(Locale.ROOT).matches(".*/pluginfile\\.php/.*\\.(pdf|docx|xlsx|pptx)"))return false;
        fetch(url,Uri.parse(url).getLastPathSegment());
        return true;
    }
    void fetch(String url,String name){
        if(panel!=null || app.lock.locked || !app.isMoodle(Uri.parse(url)))return;
        screen("Opening document…");
        load(()->new Vault.Item(name,app.download(url)),false);
    }
    void load(Callable<Vault.Item> source,boolean saved){
        int token=epoch;
        jobs.execute(()->{
            try{
                Vault.Item file=source.call();
                String mime=validate(file);
                app.runOnUiThread(()->{if(epoch==token)preview(file,mime,saved);});
            }catch(Exception e){
                app.runOnUiThread(()->{
                    if(epoch==token){close();app.notifyUser("Cannot open file. Check sign-in and file format. PDF, DOCX, XLSX or PPTX up to 16 MB.");}
                });
            }
        });
    }
    Button action(LinearLayout parent,String label,Runnable run){
        Button b=new Button(app);
        b.setAllCaps(false);b.setText(label);b.setTextSize(13);
        b.setOnClickListener(v->run.run());
        parent.addView(b,new LinearLayout.LayoutParams(0,-2,1));
        return b;
    }
    LinearLayout row(){
        LinearLayout r=new LinearLayout(app);panel.addView(r);return r;
    }
    void screen(String title){
        close();
        panel=new LinearLayout(app);panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(Color.WHITE);
        int pad=app.navigation.dp(12);
        panel.setPadding(pad,pad,pad,pad);
        app.root.addView(panel,app.root.getChildCount()-1);
        app.content.setVisibility(View.INVISIBLE);
        if(app.sheet!=null)app.sheet.setVisibility(View.INVISIBLE);
        app.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout head=row();
        TextView text=new TextView(app);text.setText(title);text.setTextSize(17);text.setMaxLines(3);
        head.addView(text,new LinearLayout.LayoutParams(0,-2,3));
        action(head,"Close",this::close);
    }
    void close(){
        epoch++;release();
        if(panel==null)return;
        app.root.removeView(panel);panel=null;
        if(!app.lock.locked){
            if(app.sheet!=null)app.sheet.setVisibility(View.VISIBLE);
            else app.content.setVisibility(View.VISIBLE);
            if(app.sheet==null && !app.lock.enabled())app.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }
    void reset(boolean erase){
        close();ReaderProvider.revoke(app);
        if(erase)disableStorage();
    }
    void destroy(){close();jobs.shutdown();}
    void library(){
        screen("Offline coursework");
        Switch toggle=new Switch(app);
        toggle.setText("Offline storage");
        toggle.setTextSize(17);
        toggle.setMinHeight(app.navigation.dp(56));
        toggle.setChecked(enabled());
        panel.addView(toggle);
        TextView info=new TextView(app);
        info.setText(enabled()?"Only files you choose to save are kept on this phone.":
            "View coursework online without saving copies in Dueboard. Enable App lock to use offline storage.");
        panel.addView(info);
        toggle.setOnClickListener(v->{
            toggle.setChecked(enabled());
            if(!enabled()){
                if(!app.lock.enabled()){close();app.lock.options();return;}
                if(prefs.getBoolean("erasePending",false)){app.notifyUser("Wait for offline deletion to finish.");return;}
                prefs.edit().putBoolean("offline",true).apply();
                library();
                return;
            }
            screen("Turn off offline storage?");
            TextView warning=new TextView(app);
            warning.setText("This deletes all offline copies in Dueboard. Moodle originals and App lock will stay unchanged.");
            panel.addView(warning);
            LinearLayout choices=row();
            action(choices,"Cancel",this::library);
            action(choices,"Delete and turn off",()->{disableStorage();library();});
        });
        if(!enabled())return;
        int token=epoch;
        TextView hint=new TextView(app);
        hint.setText("Loading…");panel.addView(hint);
        ScrollView scroll=new ScrollView(app);
        LinearLayout list=new LinearLayout(app);list.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(list);panel.addView(scroll);
        jobs.execute(()->{
            try{
                Map<String,String> names=vault.list();
                app.runOnUiThread(()->{
                    if(token!=epoch)return;
                    hint.setText(names.isEmpty()?"Open a Moodle document and tap Save offline.":"Saved on this device. Disconnecting deletes these copies.");
                    names.forEach((id,name)->{
                        LinearLayout line=new LinearLayout(app);list.addView(line);
                        Button open=action(line,name,()->{
                            screen("Opening…");
                            load(()->new Vault.Item(name,vault.read(id)),true);
                        });
                        open.setLayoutParams(new LinearLayout.LayoutParams(0,-2,3));
                        action(line,"Delete",()->{jobs.execute(()->vault.remove(id));library();});
                    });
                });
            }catch(Exception e){app.notifyUser("Cannot load offline files.");}
        });
    }
    void preview(Vault.Item file,String mime,boolean saved){
        screen(file.name);
        if(mime.equals("application/pdf")){
            ImageView image=new ImageView(app);
            panel.addView(image,new LinearLayout.LayoutParams(-1,0,1));
            LinearLayout controls=row();
            TextView label=new TextView(app);
            class Pages {
                int index;
                Button prev,next;
                void show(int page){
                    int token=epoch;
                    prev.setEnabled(false);next.setEnabled(false);label.setText("Loading…");
                    ServiceConnection connection=new ServiceConnection(){
                        void fail(){
                            if(renderer!=this)return;
                            release();label.setText("No preview");
                        }
                        @Override public void onServiceDisconnected(ComponentName n){fail();}
                        @Override public void onServiceConnected(ComponentName n,IBinder service){
                            if(token!=epoch || renderer!=this)return;
                            try(ParcelFileDescriptor fd=ReaderProvider.descriptor(app,file.bytes,null)){
                                Message request=Message.obtain();
                                request.arg1=page;
                                request.getData().putParcelable("file",fd);
                                request.replyTo=new Messenger(new Handler(Looper.getMainLooper(),response->{
                                    if(token!=epoch || renderer!=this)return true;
                                    Bitmap bitmap=response.getData().getParcelable("image");
                                    int total=response.arg1;
                                    if(bitmap==null || total<=page){fail();return true;}
                                    release();
                                    index=page;image.setImageBitmap(bitmap);label.setText((page+1)+" / "+total);
                                    prev.setEnabled(page>0);next.setEnabled(page+1<total);
                                    return true;
                                }));
                                new Messenger(service).send(request);
                            }catch(Exception e){fail();}
                        }
                    };
                    if(app.bindService(new Intent(app,PdfService.class),connection,Context.BIND_AUTO_CREATE)){
                        renderer=connection;
                        ui.postDelayed(()->{if(renderer==connection){release();label.setText("Preview timed out");}},15000);
                    }else label.setText("No preview");
                }
            }
            Pages pages=new Pages();
            pages.prev=action(controls,"Previous",()->pages.show(pages.index-1));
            controls.addView(label);
            pages.next=action(controls,"Next",()->pages.show(pages.index+1));
            pages.show(0);
        }
        TextView note=new TextView(app);
        note.setText("Only open trusted files. External apps may retain a copy.");
        panel.addView(note);
        LinearLayout buttons=row();
        if(!saved && enabled()){
            Button save=action(buttons,"Save offline",()->{});
            save.setOnClickListener(v->{
                if(!enabled())return;
                save.setEnabled(false);
                jobs.execute(()->{
                    try{vault.save(file);app.runOnUiThread(()->save.setText("Saved"));}
                    catch(Exception e){app.notifyUser("Could not save. Check device lock and storage.");app.runOnUiThread(()->save.setEnabled(true));}
                });
            });
        }else if(saved)action(buttons,"Offline",this::library);
        if(mime.equals("application/pdf"))action(buttons,"Google Drive",()->open(file,mime,true));
        action(buttons,"Open with…",()->open(file,mime,false));
    }
    void open(Vault.Item file,String mime,boolean drive){
        Intent view=ReaderProvider.offer(app,file,mime);
        try{
            if(drive)app.startActivity(view.setPackage("com.google.android.apps.docs"));
            else app.startActivity(Intent.createChooser(view,"Open with"));
        }catch(ActivityNotFoundException|SecurityException e){
            if(drive){app.notifyUser("Drive viewer unavailable. Choose another app.");open(file,mime,false);}
            else app.notifyUser("No compatible viewer installed.");
        }
    }
}
