package net.spex.codedeck

import android.content.Context

data class PairedServer(
    val host: String,
    val httpsPort: Int,
    val plainPort: Int,
    val caPem: String,
    /** Saved `codedeck_device=<id>.<secret>` cookie for background SSE and seamless LAN IP changes. */
    val cookie: String? = null,
) {
    val baseUrl: String get() = "https://$host:$httpsPort"
}

/** Persists the paired CodeDeck desktop instance, its pinned CA certificate, and preferences. */
class ServerStore(context: Context) {
    private val prefs = context.getSharedPreferences("codedeck_server", Context.MODE_PRIVATE)

    fun load(): PairedServer? {
        val host = prefs.getString("host", null)?.takeIf { it.isNotBlank() } ?: return null
        val httpsPort = prefs.getInt("https_port", 0).takeIf { it > 0 } ?: return null
        val plainPort = prefs.getInt("plain_port", httpsPort + 1)
        val caPem = prefs.getString("ca_pem", null)?.takeIf { it.isNotBlank() } ?: return null
        val cookie = prefs.getString("cookie", null)?.takeIf { it.isNotBlank() }
        return PairedServer(host, httpsPort, plainPort, caPem, cookie)
    }

    fun save(server: PairedServer) {
        prefs.edit()
            .putString("host", server.host)
            .putInt("https_port", server.httpsPort)
            .putInt("plain_port", server.plainPort)
            .putString("ca_pem", server.caPem)
            .apply {
                if (server.cookie != null) putString("cookie", server.cookie)
            }
            .apply()
    }

    fun isNotifyEnabled(): Boolean = prefs.getBoolean("notify_enabled", false)

    fun setNotifyEnabled(enabled: Boolean) {
        prefs.edit().putBoolean("notify_enabled", enabled).apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }
}
