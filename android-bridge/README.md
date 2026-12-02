# Next Android WebView Contacts Bridge Setup

1. Add permission in `app/src/main/AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.READ_CONTACTS" />
```

2. Attach `ContactsBridge` inside your `AndroidApp` `@JavascriptInterface` (or directly alongside your existing `requestPushPermission()` / `getFCMToken()` bridge methods):

```kotlin
// Inside MainActivity.kt
private lateinit var contactsBridge: ContactsBridge

// During WebView setup:
contactsBridge = ContactsBridge(this, webView)
// If you already have an AndroidAppBridge class registered as "AndroidApp",
// expose these 3 methods on it forwarding to contactsBridge:
// - hasContactPermission(): Boolean
// - requestContactPermission()
// - syncContactsAsync(userId: String?, defaultCountryCode: String?)

override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    contactsBridge.onRequestPermissionsResult(requestCode, grantResults)
}
```
