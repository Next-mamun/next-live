package com.nextmedia.app.bridge

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.provider.ContactsContract
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.next.app.security.AppIntegrityGuard
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Android WebView JavaScript Bridge ("AndroidApp") for Privacy-First Contact Discovery.
 *
 * Security & Play Policy guarantees:
 * 1. Never requests READ_CONTACTS until the web UI displays a Prominent Disclosure dialog
 *    and explicitly calls window.AndroidApp.requestContactPermission().
 * 2. Normalizes phone numbers to canonical E.164/digits and hashes them with SHA-256
 *    BEFORE passing anything to the WebView or backend.
 * 3. Encrypts contact display names using AES-256-GCM prior to leaving native memory.
 * 4. Never logs raw phone numbers or contact names to Logcat.
 */
class ContactsBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        const val REQUEST_CODE_READ_CONTACTS = 4091
        private const val MAX_CONTACTS = 1500
        private const val CONTACT_SALT_PREFIX = "next-contact-seal-v1:"
        private val ioExecutor = Executors.newSingleThreadExecutor()
    }

    @JavascriptInterface
    fun hasContactPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
    }

    @JavascriptInterface
    fun requestContactPermission() {
        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            if (hasContactPermission()) {
                dispatchPermissionResult(true, permanentlyDenied = false)
            } else {
                ActivityCompat.requestPermissions(
                    activity,
                    arrayOf(Manifest.permission.READ_CONTACTS),
                    REQUEST_CODE_READ_CONTACTS
                )
            }
        }
    }

    /**
     * Call this from MainActivity.onRequestPermissionsResult(...)
     */
    fun onRequestPermissionsResult(requestCode: Int, grantResults: IntArray) {
        if (requestCode != REQUEST_CODE_READ_CONTACTS) return
        val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
        val shouldShowRationale = ActivityCompat.shouldShowRequestPermissionRationale(
            activity,
            Manifest.permission.READ_CONTACTS
        )
        dispatchPermissionResult(
            granted = granted,
            permanentlyDenied = !granted && !shouldShowRationale
        )
    }

    /**
     * Asynchronous contact reader + normalizer + SHA-256 hasher + AES-GCM name sealer.
     * Dispatches `next_contacts_sync_result` CustomEvent back to the WebView.
     */
    @JavascriptInterface
    fun syncContactsAsync(userId: String?, defaultCountryCode: String?) {
        val safeUserId = (userId ?: "").trim()
        val safeCountry = normalizeCountryDialCode(defaultCountryCode)

        if (!hasContactPermission()) {
            dispatchSyncResult(ok = false, contacts = JSONArray(), error = "permission_denied")
            return
        }

        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            ioExecutor.execute {
                try {
                    val hashedContacts = readNormalizeAndHashContacts(safeUserId, safeCountry)
                    dispatchSyncResult(ok = true, contacts = hashedContacts, error = null)
                } catch (_: Exception) {
                    dispatchSyncResult(ok = false, contacts = JSONArray(), error = "sync_failed")
                }
            }
        }
    }

    private fun readNormalizeAndHashContacts(userId: String, defaultCountryCode: String): JSONArray {
        val result = JSONArray()
        val seenHashes = HashSet<String>()
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )

        val cursor = activity.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
        )

        cursor?.use { c ->
            val nameIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)

            while (c.moveToNext() && result.length() < MAX_CONTACTS) {
                val rawName = if (nameIdx >= 0) c.getString(nameIdx)?.trim().orEmpty() else ""
                val rawNumber = if (numIdx >= 0) c.getString(numIdx)?.trim().orEmpty() else ""

                val normalized = normalizePhoneNumber(rawNumber, defaultCountryCode) ?: continue
                val phoneHash = sha256Hex(normalized)

                if (!seenHashes.add(phoneHash)) continue

                val encryptedName = if (rawName.isNotEmpty() && userId.isNotEmpty()) {
                    encryptAesGcm(rawName.take(80), userId)
                } else {
                    ""
                }

                val item = JSONObject().apply {
                    put("phone_hash", phoneHash)
                    if (encryptedName.isNotEmpty()) {
                        put("contact_name_encrypted", encryptedName)
                    }
                }
                result.put(item)
            }
        }

        return result
    }

    private fun normalizeCountryDialCode(raw: String?): String {
        val digits = (raw ?: "+880").replace(Regex("[^0-9]"), "")
        return if (digits.isNotEmpty()) "+$digits" else "+880"
    }

    /**
     * Produces canonical E.164-like string matching TypeScript normalizePhoneNumber().
     * Examples:
     *  - "01712-345678" (+880 default) -> "+8801712345678"
     *  - "008801712345678"             -> "+8801712345678"
     *  - "+880 1712 345678"            -> "+8801712345678"
     */
    private fun normalizePhoneNumber(raw: String, defaultCountryCode: String): String? {
        val cleaned = raw.trim().replace(Regex("[\\s\\-().]"), "")
        if (cleaned.isEmpty()) return null

        val withPlus = when {
            cleaned.startsWith("+") -> "+" + cleaned.substring(1).replace(Regex("[^0-9]"), "")
            cleaned.startsWith("00") -> "+" + cleaned.substring(2).replace(Regex("[^0-9]"), "")
            else -> {
                val digitsOnly = cleaned.replace(Regex("[^0-9]"), "")
                if (digitsOnly.length < 7) return null
                val ccDigits = defaultCountryCode.replace("+", "")
                when {
                    digitsOnly.startsWith(ccDigits) && digitsOnly.length >= ccDigits.length + 7 ->
                        "+$digitsOnly"
                    digitsOnly.startsWith("0") ->
                        "+$ccDigits${digitsOnly.substring(1)}"
                    else ->
                        "+$ccDigits$digitsOnly"
                }
            }
        }

        val finalDigits = withPlus.substring(1)
        if (finalDigits.length !in 7..15) return null
        return "+$finalDigits"
    }

    private fun sha256Hex(value: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun encryptAesGcm(plainText: String, userId: String): String {
        return try {
            val keyMaterial = MessageDigest.getInstance("SHA-256")
                .digest("$CONTACT_SALT_PREFIX$userId".toByteArray(StandardCharsets.UTF_8))
            val secretKey = SecretKeySpec(keyMaterial, "AES")
            val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
            val cipherBytes = cipher.doFinal(plainText.toByteArray(StandardCharsets.UTF_8))

            val combined = ByteArray(iv.size + cipherBytes.size)
            System.arraycopy(iv, 0, combined, 0, iv.size)
            System.arraycopy(cipherBytes, 0, combined, iv.size, cipherBytes.size)
            Base64.encodeToString(combined, Base64.NO_WRAP)
        } catch (_: Exception) {
            ""
        }
    }

    private fun safeJsonForJsEval(json: JSONObject): String {
        return json.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
    }

    private fun dispatchPermissionResult(granted: Boolean, permanentlyDenied: Boolean) {
        val payload = safeJsonForJsEval(JSONObject().apply {
            put("granted", granted)
            put("permanentlyDenied", permanentlyDenied)
        })

        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('next_contacts_permission_result',{detail:$payload}));",
                null
            )
        }
    }

    private fun dispatchSyncResult(ok: Boolean, contacts: JSONArray, error: String?) {
        val payload = safeJsonForJsEval(JSONObject().apply {
            put("ok", ok)
            put("contacts", contacts)
            if (error != null) put("error", error)
        })

        activity.runOnUiThread {
            if (!AppIntegrityGuard.isApprovedAppUrl(webView.url)) return@runOnUiThread
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('next_contacts_sync_result',{detail:$payload}));",
                null
            )
        }
    }
}
