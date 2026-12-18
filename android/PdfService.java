package in.sitplanner.dueboard;

import android.app.Service;
import android.content.Intent;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.os.*;

// Isolated UID. Only a read-only descriptor for one document crosses this boundary.
public class PdfService extends Service {
    private final HandlerThread thread=new HandlerThread("Render");
    @Override public IBinder onBind(Intent intent){
        thread.start();
        return new Messenger(new Handler(thread.getLooper(),request->{
            Message response=Message.obtain();
            int page=request.arg1;
            try(ParcelFileDescriptor fd=request.getData().getParcelable("file");
                PdfRenderer renderer=new PdfRenderer(fd);
                PdfRenderer.Page p=renderer.openPage(page)){
                float scale=1600f/Math.max(p.getWidth(),p.getHeight());
                Bitmap bitmap=Bitmap.createBitmap(Math.max(1,(int)(scale*p.getWidth())),
                    Math.max(1,(int)(scale*p.getHeight())),Bitmap.Config.ARGB_8888);
                bitmap.eraseColor(Color.WHITE);
                p.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                response.arg1=renderer.getPageCount();
                response.getData().putParcelable("image",bitmap);
            }catch(Exception e){response.arg1=0;}
            try{request.replyTo.send(response);}catch(RemoteException ignored){}
            return true;
        })).getBinder();
    }
    @Override public void onDestroy(){thread.quitSafely();super.onDestroy();}
}
