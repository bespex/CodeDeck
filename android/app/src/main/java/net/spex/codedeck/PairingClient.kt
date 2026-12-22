package net.spex.codedeck

import android.net.Uri
import android.os.Build
import android.webkit.CookieManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/**
 * Pairs this Android device with CodeDeck's local web server:
 * 1. Fetches CodeDeck's own CA certificate from the plain HTTP port (`/codedeck-ca.crt`).
 * 2. Sends `POST /api/pair` over HTTPS pinned to that CA.
 * 3. Stores the returned `codedeck_device` cookie in the WebView's CookieManager.
 */
object PairingClient {
    private const val DEFAULT_HTTPS_PORT = 7420

    data class ParsedTarget(
        val host: String,
        val httpsPort: Int,
        val plainPort: Int,
        val code: String?,
        /** False when the user typed host:port without http:// or https:// so both port roles may be tried. */
        val explicitScheme: Boolean = true,
    )

    fun parseInput(rawUrl: String, manualCode: String? = null): ParsedTarget {
        val trimmed = rawUrl.trim()
        val hasScheme = trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        val withScheme = if (hasScheme) trimmed else "http://$trimmed"
        val uri = Uri.parse(withScheme)
        val host = uri.host?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Ungültige Adresse")
        val port = uri.port
        val (httpsPort, plainPort) = when {
            !hasScheme && port <= 0 -> DEFAULT_HTTPS_PORT to (DEFAULT_HTTPS_PORT + 1)
            !hasScheme && port == DEFAULT_HTTPS_PORT -> DEFAULT_HTTPS_PORT to (DEFAULT_HTTPS_PORT + 1)
            !hasScheme -> (port - 1) to port
            uri.scheme.equals("https", ignoreCase = true) && port > 0 -> port to (port + 1)
            uri.scheme.equals("http", ignoreCase = true) && port > 0 -> (port - 1) to port
            else -> DEFAULT_HTTPS_PORT to (DEFAULT_HTTPS_PORT + 1)
        }
        val code = manualCode?.trim()?.takeIf { it.isNotEmpty() }
            ?: uri.getQueryParameter("code")?.trim()?.takeIf { it.isNotEmpty() }
        return ParsedTarget(host, httpsPort, plainPort, code, explicitScheme = hasScheme || port <= 0)
    }

    fun pair(target: ParsedTarget): PairedServer {
        val code = target.code?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Koppel-Code fehlt")
        val (httpsPort, plainPort, caPem) = fetchCaResolvingPorts(target)
        // Validate that we actually got a parseable X.509 CA certificate
        CertPinning.parsePem(caPem)

        val origin = "https://${target.host}:$httpsPort"
        val conn = (URL("$origin/api/pair").openConnection() as HttpsURLConnection).apply {
            sslSocketFactory = CertPinning.sslSocketFactory(caPem)
            requestMethod = "POST"
            connectTimeout = 8_000
            readTimeout = 8_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Origin", origin)
        }
        val deviceName = "${Build.MODEL} (CodeDeck App)"
        val payload = JSONObject().put("code", code).put("name", deviceName).toString()
        conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }

        val status = conn.responseCode
        val body = (if (status in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        if (status !in 200..299) {
            val err = runCatching { JSONObject(body).optString("error") }.getOrNull()?.takeIf { it.isNotBlank() }
            throw IllegalStateException(err ?: "Koppeln fehlgeschlagen (HTTP $status)")
        }

        val cookies = conn.headerFields["Set-Cookie"] ?: conn.headerFields["set-cookie"] ?: emptyList()
        val deviceCookie = cookies.firstOrNull { it.startsWith("codedeck_device=") }
            ?: throw IllegalStateException("Server hat kein Geräte-Cookie gesendet")
        val cookiePair = deviceCookie.substringBefore(';').trim()
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setCookie(origin, deviceCookie)
        cookieManager.flush()

        return PairedServer(target.host, httpsPort, plainPort, caPem, cookie = cookiePair)
    }

    private fun fetchCaResolvingPorts(target: ParsedTarget): Triple<Int, Int, String> {
        val first = runCatching { fetchCa(target.host, target.plainPort) }
        if (first.isSuccess) {
            return Triple(target.httpsPort, target.plainPort, first.getOrThrow())
        }
        // Without an explicit scheme the user may have entered the HTTPS port instead of the plain port
        if (!target.explicitScheme) {
            val altHttps = target.plainPort
            val altPlain = target.plainPort + 1
            val second = runCatching { fetchCa(target.host, altPlain) }
            if (second.isSuccess) {
                return Triple(altHttps, altPlain, second.getOrThrow())
            }
        }
        throw first.exceptionOrNull()!!
    }

    private fun fetchCa(host: String, plainPort: Int): String {
        val conn = (URL("http://$host:$plainPort/codedeck-ca.crt").openConnection() as HttpURLConnection).apply {
            connectTimeout = 8_000
            readTimeout = 8_000
        }
        val status = conn.responseCode
        if (status !in 200..299) {
            throw IllegalStateException("CA-Zertifikat konnte nicht geladen werden (HTTP $status)")
        }
        return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
    }
}
