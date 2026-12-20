package in.sitplanner.dueboard;

import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import java.security.MessageDigest;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import android.view.*;
import android.widget.*;

final class AppLock {
    private final MainActivity app;
    private final SharedPreferences prefs;
    private final LinearLayout cover;
    private final TextView status;
    private CancellationSignal prompt;
    private AlertDialog settings;
    boolean locked;
    private boolean autoPrompt;

    AppLock(MainActivity app) {
        this.app=app;
        prefs=app.getSharedPreferences("privacy",0);
        cover=new LinearLayout(app);
        cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);
        cover.setBackgroundColor(app.palette(android.R.color.system_accent1_900,0xff101b33));
        cover.setClickable(true);
        TextView heading=new TextView(app);
        heading.setText("Dueboard is locked");
        heading.setTextSize(23);
        heading.setTextColor(Color.WHITE);
        cover.addView(heading);
        status=new TextView(app);
        status.setTextColor(app.palette(android.R.color.system_accent1_100,0xffc9d8fa));
        status.setGravity(Gravity.CENTER);
        status.setPadding(40,30,40,40);
        cover.addView(status);
        Button retry=new Button(app);
        retry.setText("Unlock");
        retry.setOnClickListener(v->authenticate(Action.OPEN));
        cover.addView(retry);
        cover.setVisibility(View.GONE);
        app.root.addView(cover);
        if(enabled())protect();
    }

    boolean enabled(){return prefs.getBoolean("locked",false);}

    void options(){
        if(Build.VERSION.SDK_INT<30){
            app.notifyUser("App lock requires Android 11 or newer.");
            return;
        }
        boolean active=enabled();
        AlertDialog.Builder builder=new AlertDialog.Builder(app)
            .setTitle("App lock")
            .setMessage(active?"Dueboard locks when you leave. Turning off the lock deletes offline files.":"Use fingerprint or your device PIN, pattern or password each time you open or return to Dueboard.")
            .setNegativeButton("Cancel",null)
            .setPositiveButton(active?"Lock now":"Enable lock",(d,i)->{
                if(active){protect();resume();}
                else authenticate(Action.ENABLE);
            });
        if(active)builder.setNeutralButton("Turn off",(d,i)->authenticate(Action.DISABLE));
        settings=builder.show();
    }

    private void protect(){
        app.docs.close();
        locked=true;
        app.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        app.content.setVisibility(View.INVISIBLE);
        if(app.sheet!=null)app.sheet.setVisibility(View.INVISIBLE);
        cover.setVisibility(View.VISIBLE);
        status.setText("Verify your identity to continue.");
    }

    void resume(){
        autoPrompt=locked;
        if(app.hasWindowFocus())onFocus();
    }

    void onFocus(){
        if(autoPrompt && locked){
            autoPrompt=false;
            authenticate(Action.OPEN);
        }
    }

    void background(){
        autoPrompt=false;
        destroy();
        if(enabled())protect();
    }

    void destroy(){
        if(settings!=null)settings.dismiss();
        CancellationSignal old=prompt;
        prompt=null;
        if(old!=null)old.cancel();
    }

    enum Action { OPEN, ENABLE, DISABLE }

    private static final String KEY = "dueboard.app.lock.v1";

    // Android 11+ authorizes one operation per prompt. Fingerprints and screen
    // credentials share the same key, but only the fingerprint API handles biometrics.
    private Mac prepareProof() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_SIGN)
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(true)
                .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL)
                .build());
            generator.generateKey();
            prefs.edit().remove("lockProof").apply();
        }
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(store.getKey(KEY, null));
        return mac;
    }

    private boolean verified(Mac expected, Mac authorized) {
        if (authorized != expected) return false;
        try {
            byte[] proof = authorized.doFinal(KEY.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            String prior = prefs.getString("lockProof", null);
            if (prior != null) return MessageDigest.isEqual(proof, Base64.decode(prior, Base64.NO_WRAP));
            // First verified use, including upgrades from the callback-only lock.
            return prefs.edit().putString("lockProof", Base64.encodeToString(proof, Base64.NO_WRAP)).commit();
        } catch (RuntimeException e) {
            return false;
        }
    }

    private void verificationFailed(){
        prompt=null;
        if(locked)status.setText("Could not verify screen lock. Tap Unlock to retry.");
        else app.notifyUser("Could not verify screen lock. Try again.");
    }

    private void authenticate(Action action){
        if(prompt!=null || Build.VERSION.SDK_INT<30 || app.isDestroyed())return;
        // BiometricPrompt cannot restrict biometric authentication to fingerprints.
        android.hardware.fingerprint.FingerprintManager fp=app.getSystemService(android.hardware.fingerprint.FingerprintManager.class);
        if(fp==null || !fp.isHardwareDetected() || !fp.hasEnrolledFingerprints()){
            credential(action);
            return;
        }
        final Mac proof;
        try { proof=prepareProof(); }
        catch(Exception e){credential(action);return;}
        CancellationSignal signal=new CancellationSignal();
        prompt=signal;
        settings=new AlertDialog.Builder(app).setTitle("Verify fingerprint")
            .setMessage("Touch the fingerprint sensor to continue.")
            .setPositiveButton("Use screen lock",(d,i)->{prompt=null;signal.cancel();credential(action);})
            .setNegativeButton("Cancel",(d,i)->destroy()).setOnCancelListener(d->destroy()).show();
        fp.authenticate(new android.hardware.fingerprint.FingerprintManager.CryptoObject(proof),signal,0,new android.hardware.fingerprint.FingerprintManager.AuthenticationCallback(){
            @Override public void onAuthenticationFailed(){
                if(prompt==signal)settings.setMessage("Fingerprint not recognised. Try again.");
            }
            @Override public void onAuthenticationError(int code,CharSequence msg){
                if(prompt==signal){prompt=null;settings.dismiss();credential(action);}
            }
            @Override public void onAuthenticationSucceeded(android.hardware.fingerprint.FingerprintManager.AuthenticationResult result){
                if(prompt!=signal)return;
                settings.dismiss();
                if(result.getCryptoObject()!=null && verified(proof,result.getCryptoObject().getMac())){
                    success(signal,action);
                }else{
                    prompt=null;
                    credential(action);
                }
            }
        },null);
    }

    private void credential(Action action){
        if(prompt!=null || Build.VERSION.SDK_INT<30 || app.isDestroyed())return;
        int methods=BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        BiometricManager manager=app.getSystemService(BiometricManager.class);
        if(manager==null || manager.canAuthenticate(methods)!=BiometricManager.BIOMETRIC_SUCCESS){
            String message="Set up a screen lock in Android Settings, then try again.";
            if(locked)status.setText(message);
            else app.notifyUser(message);
            return;
        }
        final Mac proof;
        try { proof=prepareProof(); }
        catch(Exception e){verificationFailed();return;}
        CancellationSignal current=new CancellationSignal();
        prompt=current;
        String title=action==Action.OPEN?"Unlock Dueboard":action==Action.ENABLE?"Enable app lock":"Turn off app lock";
        new BiometricPrompt.Builder(app).setTitle(title).setAllowedAuthenticators(methods)
            .build().authenticate(new BiometricPrompt.CryptoObject(proof),current,app.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
                @Override public void onAuthenticationError(int code,CharSequence reason){
                    if(prompt!=current)return;
                    prompt=null;
                    if(locked)status.setText("Still locked. Tap Unlock to try again.");
                    else app.notifyUser("App lock settings unchanged.");
                }

                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){
                    if(prompt!=current)return;
                    if(result.getCryptoObject()!=null && verified(proof,result.getCryptoObject().getMac())){
                        success(current,action);
                    }else verificationFailed();
                }
            });
    }

    private void success(CancellationSignal current, Action action){
                    if(prompt!=current)return;
                    prompt=null;
                    if(action!=Action.OPEN){
                        boolean enable=action==Action.ENABLE;
                        if(!enable)app.docs.reset(true);
                        prefs.edit().putBoolean("locked",enable).apply();
                        app.notifyUser(enable?"App lock enabled":"App lock disabled");
                    }
                    locked=false;
                    cover.setVisibility(View.GONE);
                    if(app.docs.panel!=null)app.docs.panel.setVisibility(View.VISIBLE);
                    else if(app.sheet==null)app.content.setVisibility(View.VISIBLE);
                    else app.sheet.setVisibility(View.VISIBLE);
                    if(enabled())app.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    else if(app.sheet==null)app.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
