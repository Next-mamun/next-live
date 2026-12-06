# Next Android WebView Permissions & Contacts Bridge Setup

1. Add required permissions in `app/src/main/AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.READ_CONTACTS" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
```

2. Recommended WebView settings in `MainActivity.kt` so mic, camera, audio playback, and WebRTC work reliably:

```kotlin
webView.settings.apply {
    javaScriptEnabled = true
    domStorageEnabled = true
    mediaPlaybackRequiresUserGesture = false
    allowFileAccess = false
    allowContentAccess = false
    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
}
```

3. Attach `AppIntegrityGuard`, `ContactsBridge`, and `WebViewPermissionsBridge` in `MainActivity.kt`:

```kotlin
private lateinit var integrityGuard: AppIntegrityGuard
private lateinit var contactsBridge: ContactsBridge
private lateinit var mediaPermissionsBridge: WebViewPermissionsBridge

// First check APK signature & tamper integrity BEFORE loading any page:
integrityGuard = AppIntegrityGuard(this, allowDebugBuild = BuildConfig.DEBUG)
if (!integrityGuard.enforceOrBlock(this, webView)) return
integrityGuard.hardenWebView(webView)

// During WebView setup:
contactsBridge = ContactsBridge(this, webView)
mediaPermissionsBridge = WebViewPermissionsBridge(this, webView)

webView.webChromeClient = object : WebChromeClient() {
    override fun onPermissionRequest(request: PermissionRequest?) {
        mediaPermissionsBridge.handleWebPermissionRequest(request)
    }

    override fun onPermissionRequestCanceled(request: PermissionRequest?) {
        super.onPermissionRequestCanceled(request)
    }
}

// Inside your @JavascriptInterface AndroidAppBridge, expose/forward:
// - isIntegrityVerified(): Boolean -> integrityGuard.isIntegrityVerified()
// - hasContactPermission() / requestContactPermission() / syncContactsAsync(...) -> contactsBridge
// - hasMicPermission() / requestMicPermission() -> mediaPermissionsBridge
// - hasCameraPermission() / requestCameraPermission() -> mediaPermissionsBridge
// - hasPushPermission() / requestPushPermission() -> mediaPermissionsBridge
// - openAppSettings() -> mediaPermissionsBridge

override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    contactsBridge.onRequestPermissionsResult(requestCode, grantResults)
    mediaPermissionsBridge.onRequestPermissionsResult(requestCode, permissions, grantResults)
}
```

4. Release APK Anti-Mod & Anti-Tamper Checklist (`app/build.gradle.kts` & `AndroidManifest.xml`):
   - Set `android:usesCleartextTraffic="false"` and `android:allowBackup="false"` in `AndroidManifest.xml`.
   - Enable R8 full obfuscation and resource shrinking in release builds:
     ```kotlin
     buildTypes {
         release {
             isMinifyEnabled = true
             isShrinkResources = true
             proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
         }
     }
     ```
   - Enable **Firebase App Check** (Play Integrity provider for Android + reCAPTCHA Enterprise for web) in Firebase Console -> App Check to enforce hardware-backed attestation on Firestore/Auth.
   - Distribute via Google Play App Signing + Google Play Integrity API so modified/modded APKs fail signature & device attestation checks before reaching backend APIs.

