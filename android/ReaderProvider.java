package in.sitplanner.dueboard;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.*;
import android.os.storage.StorageManager;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.UUID;

public class ReaderProvider extends ContentProvider {
    static final Handler main=new Handler(Looper.getMainLooper());
    static final HandlerThread worker=new HandlerThread("Document reads");
    static {worker.start();}
    static volatile Uri active;
    static volatile Vault.Item item;
    static volatile String type;
    static synchronized void revoke(Context app){
        Uri old=active;
        active=null;item=null;
        if(old!=null)app.revokeUriPermission(old,Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }
    static synchronized Intent offer(Context app,Vault.Item file,String mime){
        revoke(app);
        Uri uri=Uri.parse("content://in.sitplanner.dueboard.reader/"+UUID.randomUUID());
        item=file;type=mime;active=uri;
        main.postDelayed(()->{if(uri.equals(active))revoke(app);},600000);
        Intent view=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,mime)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        view.setClipData(ClipData.newRawUri("Coursework",uri));
        return view;
    }
    static ParcelFileDescriptor descriptor(Context app,byte[] bytes,Uri grant)throws IOException{
        return app.getSystemService(StorageManager.class).openProxyFileDescriptor(
            ParcelFileDescriptor.MODE_READ_ONLY,new ProxyFileDescriptorCallback(){
                @Override public long onGetSize(){return bytes.length;}
                @Override public int onRead(long offset,int count,byte[] dest){
                    if(grant!=null && !grant.equals(active))return 0;
                    if(offset<0 || offset>=bytes.length)return 0;
                    int n=Math.min(count,bytes.length-(int)offset);
                    System.arraycopy(bytes,(int)offset,dest,0,n);
                    return n;
                }
                @Override public void onRelease(){}
            },new Handler(worker.getLooper()));
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return uri.equals(active)?type:null;}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        synchronized(ReaderProvider.class){
            if(!"r".equals(mode)||!uri.equals(active))throw new FileNotFoundException();
            try{return descriptor(getContext(),item.bytes,uri);}
            catch(IOException e){throw new FileNotFoundException();}
        }
    }
    @Override public Cursor query(Uri uri,String[] cols,String where,String[] args,String sort){
        synchronized(ReaderProvider.class){
            if(!uri.equals(active))return null;
            String[] keys=cols==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:cols;
            MatrixCursor result=new MatrixCursor(keys);
            MatrixCursor.RowBuilder row=result.newRow();
            for(String key:keys)row.add(OpenableColumns.DISPLAY_NAME.equals(key)?item.name:
                OpenableColumns.SIZE.equals(key)?Long.valueOf(item.bytes.length):null);
            return result;
        }
    }
    @Override public int delete(Uri u,String w,String[] a){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String w,String[] a){throw new UnsupportedOperationException();}
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
}
