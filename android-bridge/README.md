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
    allowFileAccess = true
    allowContentAccess = true
}
```

3. Attach both `ContactsBridge` and `WebViewPermissionsBridge` in `MainActivity.kt`:

```kotlin
private lateinit var contactsBridge: ContactsBridge
private lateinit var mediaPermissionsBridge: WebViewPermissionsBridge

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
