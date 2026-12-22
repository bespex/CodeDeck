package net.spex.codedeck

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

/**
 * Optional foreground service listening on CodeDeck's LAN SSE stream (`/api/events`) so waiting
 * questions and finished turns notify the user even while the screen is locked.
 */
class NotificationService : Service() {
    private val running = AtomicBoolean(false)
    private var worker: Thread? = null
    @Volatile private var activeConn: HttpsURLConnection? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            ServerStore(this).setNotifyEnabled(false)
            stopSelf()
            return START_NOT_STICKY
        }
        val notification = buildStatusNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
        } else {
            startForeground(SERVICE_NOTIFICATION_ID, notification)
        }
        if (running.compareAndSet(false, true)) {
            worker = Thread(::loop, "codedeck-sse").apply { start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running.set(false)
        runCatching { activeConn?.disconnect() }
        worker?.interrupt()
        worker = null
        super.onDestroy()
    }

    private fun loop() {
        var backoffMs = 3_000L
        val store = ServerStore(this)
        while (running.get()) {
            val server = store.load()
            if (server == null || !store.isNotifyEnabled()) {
                stopSelf()
                return
            }
            val cookie = server.cookie
                ?: runCatching { CookieManager.getInstance().getCookie(server.baseUrl) }.getOrNull()
            if (cookie.isNullOrBlank()) {
                sleepQuietly(10_000)
                continue
            }
            var conn: HttpsURLConnection? = null
            try {
                conn = (URL("${server.baseUrl}/api/events").openConnection() as HttpsURLConnection).apply {
                    sslSocketFactory = CertPinning.sslSocketFactory(server.caPem)
                    connectTimeout = 10_000
                    // Server sends keep-alive comments every 20 s
                    readTimeout = 60_000
                    setRequestProperty("Accept", "text/event-stream")
                    setRequestProperty("Cookie", cookie)
                }
                activeConn = conn
                val status = conn.responseCode
                if (status == 401) {
                    store.setNotifyEnabled(false)
                    stopSelf()
                    return
                }
                if (status !in 200..299) {
                    throw IllegalStateException("HTTP $status")
                }
                backoffMs = 3_000L
                BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                    var eventName = ""
                    val data = StringBuilder()
                    while (running.get()) {
                        val line = reader.readLine() ?: break
                        when {
                            line.isEmpty() -> {
                                if (eventName == "told" && data.isNotEmpty()) {
                                    handleTold(data.toString())
                                }
                                eventName = ""
                                data.setLength(0)
                            }
                            line.startsWith("event:") -> eventName = line.substring(6).trim()
                            line.startsWith("data:") -> {
                                if (data.isNotEmpty()) data.append('\n')
                                data.append(line.substring(5).trim())
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // Network hiccup or desktop asleep: retry with backoff
            } finally {
                activeConn = null
                runCatching { conn?.disconnect() }
            }
            if (!running.get()) break
            sleepQuietly(backoffMs)
            backoffMs = (backoffMs * 2).coerceAtMost(30_000L)
        }
    }

    private fun handleTold(raw: String) {
        if (MainActivity.isForeground) return
        val obj = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val session = obj.optString("session").takeIf { it.isNotBlank() } ?: return
        val told = obj.optJSONObject("told") ?: return
        when (told.optString("kind")) {
            "request" -> {
                val ask = told.optJSONObject("ask")
                val body = when (ask?.optString("about")) {
                    "permission" -> ask.optString("text").ifBlank { getString(R.string.notify_request_fallback) }
                    "plan" -> getString(R.string.notify_plan_body)
                    "question" -> ask.optJSONArray("questions")?.optJSONObject(0)?.optString("text")
                        ?.takeIf { it.isNotBlank() }
                        ?: getString(R.string.notify_request_fallback)
                    else -> getString(R.string.notify_request_fallback)
                }
                postAlert(session, getString(R.string.notify_request_title), body.take(180))
            }
            "turn_done" -> {
                if (!told.optBoolean("stopped", false)) {
                    postAlert(session, getString(R.string.notify_done_title), getString(R.string.notify_done_body))
                }
            }
        }
    }

    private fun postAlert(session: String, title: String, body: String) {
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_SESSION, session)
        }
        val pi = PendingIntent.getActivity(
            this,
            session.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ALERTS)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(ALERT_NOTIFICATION_BASE + (session.hashCode() and 0x7fff), notification)
    }

    private fun buildStatusNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, NotificationService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_SERVICE)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(getString(R.string.notify_service_title))
            .setContentText(getString(R.string.notify_service_body))
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openIntent)
            .addAction(0, getString(R.string.notify_service_stop), stopIntent)
            .build()
    }

    private fun ensureChannels() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val serviceChannel = NotificationChannel(
            CHANNEL_SERVICE,
            getString(R.string.notify_channel_service),
            NotificationManager.IMPORTANCE_LOW,
        ).apply { setShowBadge(false) }
        val alertChannel = NotificationChannel(
            CHANNEL_ALERTS,
            getString(R.string.notify_channel_alerts),
            NotificationManager.IMPORTANCE_HIGH,
        )
        nm.createNotificationChannel(serviceChannel)
        nm.createNotificationChannel(alertChannel)
    }

    private fun sleepQuietly(ms: Long) {
        try {
            Thread.sleep(ms)
        } catch (_: InterruptedException) {
        }
    }

    companion object {
        private const val ACTION_STOP = "net.spex.codedeck.STOP_NOTIFY"
        private const val CHANNEL_SERVICE = "codedeck_service"
        private const val CHANNEL_ALERTS = "codedeck_alerts"
        private const val SERVICE_NOTIFICATION_ID = 1001
        private const val ALERT_NOTIFICATION_BASE = 2000

        fun start(context: Context) {
            val intent = Intent(context, NotificationService::class.java)
            context.startForegroundService(intent)
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, NotificationService::class.java))
        }
    }
}
