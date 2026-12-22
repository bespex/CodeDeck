package net.spex.codedeck

import android.net.http.SslCertificate
import android.os.Build
import java.io.ByteArrayInputStream
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManagerFactory

/**
 * Verifies CodeDeck's HTTPS certificates against the pinned CA certificate fetched during pairing,
 * so the user does not need to install a custom CA into Android's system credential store.
 */
object CertPinning {
    fun parsePem(pem: String): X509Certificate {
        val factory = CertificateFactory.getInstance("X.509")
        return factory.generateCertificate(ByteArrayInputStream(pem.toByteArray(Charsets.UTF_8))) as X509Certificate
    }

    fun sslSocketFactory(caPem: String): SSLSocketFactory {
        val ca = parsePem(caPem)
        val keyStore = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null, null)
            setCertificateEntry("codedeck-ca", ca)
        }
        val tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply {
            init(keyStore)
        }
        val ctx = SSLContext.getInstance("TLS").apply {
            init(null, tmf.trustManagers, null)
        }
        return ctx.socketFactory
    }

    /**
     * Returns true only if the WebView's server certificate is currently valid and cryptographically
     * signed by CodeDeck's pinned CA certificate.
     */
    fun verifyWebViewCert(sslCert: SslCertificate?, caPem: String): Boolean {
        if (sslCert == null) return false
        return try {
            val ca = parsePem(caPem)
            val serverCert = extractX509(sslCert) ?: return false
            serverCert.checkValidity()
            ca.checkValidity()
            serverCert.verify(ca.publicKey)
            true
        } catch (_: Exception) {
            false
        }
    }

    @Suppress("DEPRECATION")
    private fun extractX509(sslCert: SslCertificate): X509Certificate? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            return sslCert.x509Certificate
        }
        val bytes = SslCertificate.saveState(sslCert).getByteArray("x509-certificate") ?: return null
        val factory = CertificateFactory.getInstance("X.509")
        return factory.generateCertificate(ByteArrayInputStream(bytes)) as? X509Certificate
    }
}
