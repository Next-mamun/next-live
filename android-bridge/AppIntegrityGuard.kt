package com.next.app.security

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Debug
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.File
import java.security.MessageDigest

/**
 * Native Android Anti-Mod, Anti-Repackaging, and WebView Origin-Lock Guard for Next.
 *
 * Attach this guard inside MainActivity BEFORE loading the app URL inside WebView:
 *   val guard = AppIntegrityGuard(this)
 *   if (!guard.enforceOrBlock(this, webView)) return
 *   guard.hardenWebView(webView)
 *
 * Also pair with:
 *   1. Google Play Integrity API verification on your backend before privileged actions
 *   2. Firebase App Check (Play Integrity provider for Android)
 *   3. R8/ProGuard full-mode obfuscation & shrinkResources = true in build.gradle
 */
class AppIntegrityGuard(
    private val context: Context,
    private val allowDebugBuild: Boolean = false
) {
    companion object {
        const val EXPECTED_PACKAGE_NAME = "next.isbest"
        const val OFFICIAL_APP_URL = "https://next-nexto.vercel.app"

        // Matches public/.well-known/assetlinks.json official signing certificate SHA-256
        private val ALLOWED_SIGNING_CERT_SHA256 = setOf(
            "FA:2A:03:CB:38:9C:F3:CE:28:B3:CA:C9:83:A5:68:5D:81:4A:21:4B:FA:8B:78:E2:20:9C:13:B7:36:2D:C4:4C"
        )

        private val ALLOWED_WEBVIEW_HOSTS = setOf(
            "next-nexto.vercel.app",
            "next-489515.firebaseapp.com",
            "accounts.google.com",
            "apis.google.com",
            "nexto-done.vercel.app",
            "next-ielts.vercel.app"
        )

        @JvmStatic
        fun isApprovedAppUrl(rawUrl: String?): Boolean {
            if (rawUrl.isNullOrBlank()) return false
            return try {
                val uri = Uri.parse(rawUrl)
                uri.scheme?.lowercase() == "https" &&
                    uri.host?.lowercase() == "next-nexto.vercel.app"
            } catch (_: Exception) {
                false
            }
        }
    }

    /**
     * Verifies APK package ID + signing certificate SHA-256 + anti-debug + anti-hook checks.
     */
    fun isAppGenuine(): Boolean {
        if (context.packageName != EXPECTED_PACKAGE_NAME) return false
        if (!allowDebugBuild && isDebuggableBuild()) return false
        if (!allowDebugBuild && (Debug.isDebuggerConnected() || Debug.waitingForDebugger())) return false
        if (hasHookingFramework()) return false
        return verifySigningCertificate()
    }

    private fun isDebuggableBuild(): Boolean {
        return (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    }

    @Suppress("DEPRECATION")
    private fun verifySigningCertificate(): Boolean {
        return try {
            val pm = context.packageManager
            val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val info = pm.getPackageInfo(
                    context.packageName,
                    PackageManager.GET_SIGNING_CERTIFICATES
                )
                val signingInfo = info.signingInfo ?: return false
                if (signingInfo.hasMultipleSigners()) {
                    signingInfo.apkContentsSigners
                } else {
                    signingInfo.signingCertificateHistory
                }
            } else {
                val info = pm.getPackageInfo(
                    context.packageName,
                    PackageManager.GET_SIGNATURES
                )
                info.signatures
            }

            if (signatures.isNullOrEmpty()) return false

            signatures.any { sig ->
                val actualSha256 = sha256ColonHex(sig.toByteArray())
                ALLOWED_SIGNING_CERT_SHA256.any { expected ->
                    MessageDigest.isEqual(
                        actualSha256.toByteArray(Charsets.UTF_8),
                        expected.toByteArray(Charsets.UTF_8)
                    )
                }
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun sha256ColonHex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString(":") { "%02X".format(it) }
    }

    private fun hasHookingFramework(): Boolean {
        // Detect Xposed / LSPosed classes
        val suspiciousClasses = listOf(
            "de.robv.android.xposed.XposedBridge",
            "de.robv.android.xposed.XposedHelpers"
        )
        for (cls in suspiciousClasses) {
            try {
                Class.forName(cls)
                return true
            } catch (_: ClassNotFoundException) {
            }
        }

        // Check /proc/self/maps for Frida or Xposed native injections
        return try {
            val maps = File("/proc/self/maps").readText()
            val lower = maps.lowercase()
            lower.contains("frida") || lower.contains("xposed") || lower.contains("substrate")
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Configures strict WebView hardening against local file injection, mixed content, and remote debugging.
     */
    @SuppressLint("SetJavaScriptEnabled")
    fun hardenWebView(webView: WebView) {
        if (!allowDebugBuild) {
            WebView.setWebContentsDebuggingEnabled(false)
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
        }

        webView.webViewClient = createLockedWebViewClient()
    }

    fun createLockedWebViewClient(): WebViewClient {
        return object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return true
                return !isAllowedWebUri(uri)
            }
        }
    }

    private fun isAllowedWebUri(uri: Uri): Boolean {
        if (uri.scheme?.lowercase() != "https") return false
        val host = uri.host?.lowercase() ?: return false
        return ALLOWED_WEBVIEW_HOSTS.contains(host)
    }

    /**
     * Call before WebView.loadUrl(OFFICIAL_APP_URL). Blocks launch if APK was modified or re-signed.
     */
    fun enforceOrBlock(activity: Activity, webView: WebView): Boolean {
        if (isAppGenuine()) return true

        webView.stopLoading()
        webView.clearHistory()
        webView.clearCache(true)
        webView.loadData(
            "<html><body style='background:#09090b;color:#fff;font-family:sans-serif;padding:24px;text-align:center;'>" +
                "<h2 style='color:#f87171;'>Security Verification Failed</h2>" +
                "<p>This copy of Next has been modified or re-signed. Please install the official release.</p>" +
                "</body></html>",
            "text/html",
            "utf-8"
        )
        activity.finishAffinity()
        return false
    }

    @JavascriptInterface
    fun isIntegrityVerified(): Boolean = isAppGenuine()
}
