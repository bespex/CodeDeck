package net.spex.codedeck

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import net.spex.codedeck.databinding.ActivityMainBinding
import java.io.File
import java.net.URL
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

class MainActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMainBinding
    private lateinit var store: ServerStore
    private lateinit var discovery: ServerDiscovery
    private var server: PairedServer? = null
    private var lastBackMs: Long = 0
    private var pageLoaded = false
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private val io = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private val notifyPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                store.setNotifyEnabled(true)
                NotificationService.start(this)
            } else {
                store.setNotifyEnabled(false)
            }
            binding.webView.evaluateJavascript("window.__codedeckNotifyChanged && window.__codedeckNotifyChanged()", null)
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingFileCallback
            pendingFileCallback = null
            if (callback == null) return@registerForActivityResult
            if (result.resultCode != Activity.RESULT_OK) {
                callback.onReceiveValue(null)
                return@registerForActivityResult
            }
            val data = result.data
            val uris = buildList {
                val clip = data?.clipData
                if (clip != null) {
                    for (i in 0 until clip.itemCount) {
                        clip.getItemAt(i).uri?.let(::add)
                    }
                } else {
                    data?.data?.let(::add)
                }
            }
            callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = ServerStore(this)
        discovery = ServerDiscovery(this)
        val paired = store.load()
        if (paired == null) {
            openPairing(finishCurrent = true)
            return
        }
        server = paired

        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        // Handle system bars and soft keyboard (IME) insets explicitly for edge-to-edge (API 35+)
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(binding.webView, false)

        binding.webView.apply {
            setBackgroundColor(getColor(R.color.cd_bg))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            addJavascriptInterface(AndroidBridge(), "CodeDeckAndroid")

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView,
                    filePathCallback: ValueCallback<Array<Uri>>,
                    fileChooserParams: FileChooserParams,
                ): Boolean {
                    pendingFileCallback?.onReceiveValue(null)
                    pendingFileCallback = filePathCallback
                    val intent = runCatching {
                        fileChooserParams.createIntent().apply {
                            if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                            }
                        }
                    }.getOrElse {
                        Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "image/*"
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }
                    return try {
                        fileChooserLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        pendingFileCallback = null
                        false
                    }
                }
            }

            webViewClient = object : WebViewClient() {
                override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                    val current = server
                    if (current != null && CertPinning.verifyWebViewCert(error.certificate, current.caPem)) {
                        handler.proceed()
                    } else {
                        handler.cancel()
                        showError("Zertifikat stimmt nicht mit dem gekoppelten CodeDeck überein.")
                    }
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    val current = server
                    if (current != null && uri.host.equals(current.host, ignoreCase = true) && uri.port == current.httpsPort) {
                        if (uri.path?.startsWith("/f/") == true) {
                            openProjectFile(uri, current)
                            return true
                        }
                        return false
                    }
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    pageLoaded = true
                    CookieManager.getInstance().flush()
                    // Keep the cookie mirrored in ServerStore for IP recovery and background notifications
                    val current = server
                    if (current != null && current.cookie.isNullOrBlank()) {
                        val raw = CookieManager.getInstance().getCookie(current.baseUrl)
                        val pair = raw?.split(';')?.map { it.trim() }?.firstOrNull { it.startsWith("codedeck_device=") }
                        if (pair != null) {
                            val updated = current.copy(cookie = pair)
                            server = updated
                            store.save(updated)
                        }
                    }
                    view.evaluateJavascript("document.body && document.body.dataset && document.body.dataset.unpaired === '1'") { res ->
                        if (res == "true") {
                            Toast.makeText(this@MainActivity, R.string.unpaired_notice, Toast.LENGTH_LONG).show()
                            unpairAndRepair()
                        }
                    }
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) {
                        showError(error.description?.toString() ?: "Verbindungsfehler")
                        tryRecoverViaNsd()
                    }
                }
            }
        }

        binding.retryButton.setOnClickListener { loadHome() }
        binding.repairButton.setOnClickListener {
            openPairing(finishCurrent = false)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (binding.errorOverlay.visibility == View.VISIBLE) {
                    finish()
                    return
                }
                val js = """
                    (function() {
                        if (typeof window.__codedeckBack === 'function') return window.__codedeckBack();
                        var sheet = document.querySelector('.scrim, .sheet-bg, .backdrop');
                        if (sheet) { sheet.click(); return true; }
                        var back = document.querySelector('button[aria-label="Zurück"], button[aria-label="Back"]');
                        if (back) { back.click(); return true; }
                        return false;
                    })()
                """.trimIndent()
                binding.webView.evaluateJavascript(js) { result ->
                    if (result == "true") return@evaluateJavascript
                    if (binding.webView.canGoBack()) {
                        binding.webView.goBack()
                        return@evaluateJavascript
                    }
                    val now = System.currentTimeMillis()
                    if (now - lastBackMs < 2000) {
                        finish()
                    } else {
                        lastBackMs = now
                        Toast.makeText(this@MainActivity, R.string.back_again, Toast.LENGTH_SHORT).show()
                    }
                }
            }
        })

        if (store.isNotifyEnabled()) {
            NotificationService.start(this)
        }
        loadHome(intent?.getStringExtra(EXTRA_SESSION))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val session = intent.getStringExtra(EXTRA_SESSION)
        if (!session.isNullOrBlank()) {
            loadHome(session)
        }
    }

    override fun onResume() {
        super.onResume()
        isForeground = true
        if (pageLoaded && binding.errorOverlay.visibility != View.VISIBLE) {
            binding.webView.evaluateJavascript("window.__codedeckResume && window.__codedeckResume()", null)
        }
    }

    override fun onPause() {
        isForeground = false
        super.onPause()
    }

    override fun onDestroy() {
        super.onDestroy()
        discovery.stop()
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        io.shutdownNow()
    }

    private fun loadHome(session: String? = null) {
        val current = server ?: return openPairing(finishCurrent = true)
        binding.errorOverlay.visibility = View.GONE
        val suffix = if (session.isNullOrBlank()) "/" else "/?session=${Uri.encode(session)}"
        binding.webView.loadUrl(current.baseUrl + suffix)
    }

    private fun showError(detail: String) {
        binding.errorDetail.text = detail
        binding.errorOverlay.visibility = View.VISIBLE
    }

    /**
     * When the saved LAN IP is unreachable (e.g. after DHCP lease change), searches `_codedeck._tcp.`
     * via NSD and migrates automatically if a server verified by our pinned CA answers.
     */
    private fun tryRecoverViaNsd() {
        val current = server ?: return
        discovery.stop()
        discovery.start { found ->
            if (found.host == current.host && found.httpsPort == current.httpsPort) return@start
            io.execute {
                val verified = runCatching {
                    val conn = (URL("https://${found.host}:${found.httpsPort}/api/hello").openConnection() as HttpsURLConnection).apply {
                        sslSocketFactory = CertPinning.sslSocketFactory(current.caPem)
                        connectTimeout = 4_000
                        readTimeout = 4_000
                        current.cookie?.let { setRequestProperty("Cookie", it) }
                    }
                    val status = conn.responseCode
                    conn.disconnect()
                    // TLS handshake against pinned CA succeeded; 200 or 401 proves this is our paired computer
                    status == 200 || status == 401
                }.getOrDefault(false)
                if (verified) {
                    val migrated = current.copy(
                        host = found.host,
                        httpsPort = found.httpsPort,
                        plainPort = found.plainPort,
                    )
                    store.save(migrated)
                    mainHandler.post {
                        discovery.stop()
                        server = migrated
                        migrated.cookie?.let { pair ->
                            val cm = CookieManager.getInstance()
                            cm.setAcceptCookie(true)
                            cm.setCookie(migrated.baseUrl, "$pair; Path=/; Secure; HttpOnly; SameSite=Lax")
                            cm.flush()
                        }
                        if (store.isNotifyEnabled()) {
                            NotificationService.stop(this)
                            NotificationService.start(this)
                        }
                        Toast.makeText(this, R.string.reconnected_ip, Toast.LENGTH_SHORT).show()
                        loadHome()
                    }
                }
            }
        }
        mainHandler.postDelayed({ discovery.stop() }, 8_000)
    }

    private fun unpairAndRepair() {
        NotificationService.stop(this)
        store.clear()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        openPairing(finishCurrent = true)
    }

    private fun openPairing(finishCurrent: Boolean) {
        startActivity(Intent(this, PairActivity::class.java))
        if (finishCurrent) finish()
    }

    private fun enableNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifyPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        store.setNotifyEnabled(true)
        NotificationService.start(this)
        binding.webView.evaluateJavascript("window.__codedeckNotifyChanged && window.__codedeckNotifyChanged()", null)
    }

    @Suppress("DEPRECATION")
    private fun applySystemBars(dark: Boolean) {
        val color = Color.parseColor(if (dark) "#202328" else "#ffffff")
        window.statusBarColor = color
        window.navigationBarColor = color
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
    }

    /** Downloads a granted project file over pinned TLS and hands it to Android's viewer via FileProvider. */
    private fun openProjectFile(uri: Uri, current: PairedServer) {
        io.execute {
            val outcome = runCatching {
                val conn = (URL(uri.toString()).openConnection() as HttpsURLConnection).apply {
                    sslSocketFactory = CertPinning.sslSocketFactory(current.caPem)
                    connectTimeout = 10_000
                    readTimeout = 20_000
                }
                val status = conn.responseCode
                if (status !in 200..299) throw IllegalStateException("HTTP $status")
                val rawName = uri.lastPathSegment?.takeIf { it.isNotBlank() } ?: "file"
                val safeName = rawName.replace(Regex("[^A-Za-z0-9._-]"), "_")
                val dir = File(cacheDir, "shared").apply { mkdirs() }
                dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(15)?.forEach { it.delete() }
                val out = File(dir, safeName)
                conn.inputStream.use { input -> out.outputStream().use { input.copyTo(it) } }
                val ext = safeName.substringAfterLast('.', "").lowercase()
                val mime = conn.contentType?.substringBefore(';')?.trim()?.takeIf { it.isNotBlank() }
                    ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
                    ?: "*/*"
                out to mime
            }
            runOnUiThread {
                outcome.onSuccess { (file, mime) ->
                    val contentUri = FileProvider.getUriForFile(this, "$packageName.files", file)
                    val intent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(contentUri, mime)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    runCatching { startActivity(Intent.createChooser(intent, file.name)) }
                        .onFailure { Toast.makeText(this, R.string.open_file_failed, Toast.LENGTH_SHORT).show() }
                }.onFailure {
                    Toast.makeText(this, R.string.open_file_failed, Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun setTheme(dark: Boolean) {
            runOnUiThread { applySystemBars(dark) }
        }

        @JavascriptInterface
        fun repair() {
            runOnUiThread { unpairAndRepair() }
        }

        @JavascriptInterface
        fun switchServer() {
            runOnUiThread { openPairing(finishCurrent = false) }
        }

        @JavascriptInterface
        fun isBackgroundNotifyEnabled(): Boolean = store.isNotifyEnabled()

        @JavascriptInterface
        fun setBackgroundNotify(enabled: Boolean) {
            runOnUiThread {
                if (enabled) {
                    enableNotifications()
                } else {
                    store.setNotifyEnabled(false)
                    NotificationService.stop(this@MainActivity)
                    binding.webView.evaluateJavascript("window.__codedeckNotifyChanged && window.__codedeckNotifyChanged()", null)
                }
            }
        }
    }

    companion object {
        @Volatile
        var isForeground: Boolean = false
            private set

        const val EXTRA_SESSION = "session"
    }
}
