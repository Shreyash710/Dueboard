$ErrorActionPreference="Stop"
$PSNativeCommandUseErrorActionPreference=$true
Set-Location "$PSScriptRoot/.."
$tools=(Resolve-Path "../android-tools").Path
$android="$tools/android-15"
$platform="$tools/android-35-ext15/android.jar"
$jdk=(Get-ChildItem "C:/Program Files/Java/jdk-*" -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
$bin="$jdk/bin"
$out="$PSScriptRoot/out"
New-Item -ItemType Directory -Force "$out/classes042" | Out-Null
node android/assets.mjs
& "$bin/javac.exe" --release 8 -encoding UTF-8 -classpath $platform -d "$out/classes042" android/MainActivity.java android/AppLock.java android/BottomBar.java android/Documents.java android/PdfService.java android/Vault.java android/ReaderProvider.java
& "$bin/jar.exe" cf "$out/app.jar" -C "$out/classes042" .
& "$bin/java.exe" -cp "$android/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $platform --output $out "$out/app.jar"
& "$android/aapt2.exe" compile --dir android/res -o "$out/resources.zip"
& "$android/aapt2.exe" link -I $platform --manifest android/AndroidManifest.xml -A "$out/assets" -o "$out/raw.apk" "$out/resources.zip"
& "$bin/jar.exe" uf "$out/raw.apk" -C $out classes.dex
& "$android/zipalign.exe" -f 4 "$out/raw.apk" "$out/aligned.apk"
$key="$tools/dueboard-test.jks"
if(!(Test-Path $key)){
  & "$bin/keytool.exe" -genkeypair -alias dueboard -keystore $key -storepass android -keypass android -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=Dueboard Test"
}
$apk="$out/Dueboard-0.4.2.apk"
& "$bin/java.exe" -jar "$android/lib/apksigner.jar" sign --ks $key --ks-pass pass:android --out $apk "$out/aligned.apk"
& "$bin/java.exe" -jar "$android/lib/apksigner.jar" verify --verbose $apk
& "$android/aapt.exe" dump badging $apk | Select-Object -First 10
