package in.sitplanner.dueboard;

import android.content.Context;
import android.security.keystore.*;
import android.util.AtomicFile;
import java.io.*;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

final class Vault {
    static final String ALIAS="dueboard.offline.v1";
    final File dir;
    Vault(Context app){dir=new File(app.getNoBackupFilesDir(),"coursework");dir.mkdirs();}
    static class Item {
        final String name;
        final byte[] bytes;
        Item(String n,byte[] b){name=n;bytes=b;}
    }
    SecretKey key(boolean create)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
        if(!create)throw new IOException();
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes("GCM").setEncryptionPaddings("NoPadding")
            .setUnlockedDeviceRequired(true).build());
        return gen.generateKey();
    }
    byte[] crypt(String id,byte[] data,boolean save)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        if(save)c.init(Cipher.ENCRYPT_MODE,key(true));
        else c.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,data,0,12));
        c.updateAAD(id.getBytes("UTF-8"));
        if(!save)return c.doFinal(data,12,data.length-12);
        byte[] out=new byte[12+c.getOutputSize(data.length)];
        System.arraycopy(c.getIV(),0,out,0,12);
        c.doFinal(data,0,data.length,out,12);
        return out;
    }
    void write(File path,byte[] data)throws Exception{
        AtomicFile file=new AtomicFile(path);
        byte[] encrypted=crypt(path.getName(),data,true);
        FileOutputStream stream=file.startWrite();
        try{stream.write(encrypted);file.finishWrite(stream);}
        catch(Exception e){file.failWrite(stream);throw e;}
    }
    synchronized void save(Item item)throws Exception{
        long total=item.bytes.length;
        for(File f:dir.listFiles())total+=f.length();
        if(total>256L*1024*1024)throw new IOException();
        String id=UUID.randomUUID().toString();
        write(new File(dir,id),item.bytes);
        try{write(new File(dir,id+".name"),item.name.getBytes("UTF-8"));}
        catch(Exception e){remove(id);throw e;}
    }
    synchronized byte[] read(String id)throws Exception{
        if(!id.matches("[a-f0-9-]{36}(\\.name)?"))throw new IOException();
        File path=new File(dir,id);
        if(path.length()>MainActivity.FILE_LIMIT+28)throw new IOException();
        return crypt(id,new AtomicFile(path).readFully(),false);
    }
    synchronized Map<String,String> list()throws Exception{
        Map<String,String> names=new LinkedHashMap<>();
        for(String f:dir.list())if(f.endsWith(".name")){
            try{names.put(f.substring(0,36),new String(read(f),"UTF-8"));}
            catch(Exception e){names.put(f.substring(0,36),"Unavailable file");}
        }
        return names;
    }
    synchronized void remove(String id){
        if(!id.matches("[a-f0-9-]{36}"))return;
        new AtomicFile(new File(dir,id+".name")).delete();
        new AtomicFile(new File(dir,id)).delete();
    }
    synchronized void clear()throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        store.deleteEntry(ALIAS);
        for(File f:dir.listFiles())if(!f.delete())throw new IOException();
    }
}
