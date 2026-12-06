package com.nextmedia.app.bridge

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.next.app.security.AppIntegrityGuard
import org.json.JSONObject

/**
 * Unified Android Runtime + WebChromeClient Permission Coordinator for Next WebView.
 *
 * Fixes the classic WebView issue where Android OS permission is granted yet
 * getUserMedia() inside the page fails with NotAllowedError/PermissionDeniedError:
 *  1. Queues WebChromeClient's pending PermissionRequest until Android OS finishes
 *     ActivityCompat.requestPermissions(...) and grants ALL requested OS permissions.
 *  2. Exposes hasMicPermission/requestMicPermission, hasCameraPermission/requestCameraPermission,
 *     hasPushPermission/requestPushPermission, and openAppSettings on "AndroidApp".
 *  3. Dispatches `next_media_permission_result` CustomEvent cleanly back to WebView.
 */
class WebViewPermissionsBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        const val REQUEST_CODE_WEB_MEDIA = 4092
        const val REQUEST_CODE_JS_MEDIA = 4093
        const val REQUEST_CODE_PUSH_NOTIF = 4094
    }

    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingJsPermissionKind: String? = null

    @JavascriptInterface
    fun hasMicPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
    }

    @JavascriptInterface
    fun hasAudioPermission(): Boolean = hasMicPermission()

    @JavascriptInterface
    fun hasCameraPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
    }

    @JavascriptInterface
    fun hasMediaPermissions(audio: Boolean, video: Boolean): Boolean {
        val micOk = !audio || hasMicPermission()
        val camOk = !video || hasCameraPermission()
        return micOk && camOk
    }

    @JavascriptInterface
    fun hasPushPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    @JavascriptInterface
    fun requestMicPermission() {
        requestSingleRuntimePermission("microphone", Manifest.permission.RECORD_AUDIO)
    }

    @JavascriptInterface
    fun requestAudioPermission() = requestMicPermission()

    @JavascriptInterface
    fun requestCameraPermission() {
        requestSingleRuntimePermission("camera", Manifest.permission.CAMERA)
    }

    @JavascriptInterface
    fun requestMediaPermissions(audio: Boolean, video: Boolean) {
        val needed = mutableListOf<String>()
        if (audio && !hasMicPermission()) needed.add(Manifest.permission.RECORD_AUDIO)
        if (video && !hasCameraPermission()) needed.add(Manifest.permission.CAMERA)

        if (needed.isEmpty()) {
            dispatchMediaPermissionResult("media", granted = true, permanentlyDenied = false)
            return
        }

        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            pendingJsPermissionKind = "media"
            ActivityCompat.requestPermissions(
                activity,
                needed.toTypedArray(),
                REQUEST_CODE_JS_MEDIA
            )
        }
    }

    @JavascriptInterface
    fun requestPushPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            dispatchMediaPermissionResult("notifications", granted = true, permanentlyDenied = false)
            return
        }
        if (hasPushPermission()) {
            dispatchMediaPermissionResult("notifications", granted = true, permanentlyDenied = false)
            return
        }
        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_CODE_PUSH_NOTIF
            )
        }
    }

    @JavascriptInterface
    fun openAppSettings() {
        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            try {
                val intent = Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", activity.packageName, null)
                )
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(intent)
            } catch (_: Exception) {}
        }
    }

    /**
     * Call this inside WebChromeClient.onPermissionRequest(request: PermissionRequest)
     */
    fun handleWebPermissionRequest(request: PermissionRequest?) {
        if (request == null) return
        val requestedResources = request.resources ?: emptyArray()
        val missingAndroidPermissions = mutableListOf<String>()

        if (requestedResources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && !hasMicPermission()) {
            missingAndroidPermissions.add(Manifest.permission.RECORD_AUDIO)
        }
        if (requestedResources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && !hasCameraPermission()) {
            missingAndroidPermissions.add(Manifest.permission.CAMERA)
        }

        activity.runOnUiThread {
            if (missingAndroidPermissions.isEmpty()) {
                grantMatchingResources(request)
            } else {
                pendingWebPermissionRequest?.deny()
                pendingWebPermissionRequest = request
                ActivityCompat.requestPermissions(
                    activity,
                    missingAndroidPermissions.toTypedArray(),
                    REQUEST_CODE_WEB_MEDIA
                )
            }
        }
    }

    /**
     * Call this from MainActivity.onRequestPermissionsResult(...)
     */
    fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        when (requestCode) {
            REQUEST_CODE_WEB_MEDIA -> {
                val pending = pendingWebPermissionRequest
                pendingWebPermissionRequest = null
                if (pending != null) {
                    activity.runOnUiThread {
                        grantMatchingResources(pending)
                    }
                }
            }

            REQUEST_CODE_JS_MEDIA -> {
                val kind = pendingJsPermissionKind ?: "media"
                pendingJsPermissionKind = null
                val allGranted = grantResults.isNotEmpty() &&
                    grantResults.all { it == PackageManager.PERMISSION_GRANTED }
                val permanentlyDenied = !allGranted && permissions.any { perm ->
                    ContextCompat.checkSelfPermission(activity, perm) != PackageManager.PERMISSION_GRANTED &&
                        !ActivityCompat.shouldShowRequestPermissionRationale(activity, perm)
                }
                dispatchMediaPermissionResult(kind, allGranted, permanentlyDenied)
            }

            REQUEST_CODE_PUSH_NOTIF -> {
                val granted = grantResults.isNotEmpty() &&
                    grantResults[0] == PackageManager.PERMISSION_GRANTED
                val permanentlyDenied = !granted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    !ActivityCompat.shouldShowRequestPermissionRationale(
                        activity,
                        Manifest.permission.POST_NOTIFICATIONS
                    )
                dispatchMediaPermissionResult("notifications", granted, permanentlyDenied)
            }
        }
    }

    private fun requestSingleRuntimePermission(kind: String, manifestPermission: String) {
        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            if (ContextCompat.checkSelfPermission(activity, manifestPermission) == PackageManager.PERMISSION_GRANTED) {
                dispatchMediaPermissionResult(kind, granted = true, permanentlyDenied = false)
            } else {
                pendingJsPermissionKind = kind
                ActivityCompat.requestPermissions(
                    activity,
                    arrayOf(manifestPermission),
                    REQUEST_CODE_JS_MEDIA
                )
            }
        }
    }

    private fun grantMatchingResources(request: PermissionRequest) {
        val grantedResources = request.resources.filter { res ->
            when (res) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> hasMicPermission()
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> hasCameraPermission()
                PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID -> true
                else -> false
            }
        }.toTypedArray()

        try {
            if (grantedResources.isNotEmpty()) {
                request.grant(grantedResources)
            } else {
                request.deny()
            }
        } catch (_: Exception) {}
    }

    private fun dispatchMediaPermissionResult(kind: String, granted: Boolean, permanentlyDenied: Boolean) {
        val payload = JSONObject().apply {
            put("kind", kind)
            put("granted", granted)
            put("permanentlyDenied", permanentlyDenied)
        }.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")

        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('next_media_permission_result',{detail:$payload}));",
                null
            )
        }
    }
}
