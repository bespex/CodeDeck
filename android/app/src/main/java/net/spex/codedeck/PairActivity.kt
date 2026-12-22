package net.spex.codedeck

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.button.MaterialButton
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import net.spex.codedeck.databinding.ActivityPairBinding
import java.util.concurrent.Executors

class PairActivity : AppCompatActivity() {
    private lateinit var binding: ActivityPairBinding
    private lateinit var store: ServerStore
    private lateinit var discovery: ServerDiscovery
    private val discovered = linkedMapOf<String, DiscoveredServer>()
    private val io = Executors.newSingleThreadExecutor()

    private val scanLauncher = registerForActivityResult(ScanContract()) { result ->
        val content = result.contents ?: return@registerForActivityResult
        binding.urlInput.setText(content)
        runCatching { PairingClient.parseInput(content) }.onSuccess { parsed ->
            if (!parsed.code.isNullOrBlank()) binding.codeInput.setText(parsed.code)
        }
        startPairing(content, null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityPairBinding.inflate(layoutInflater)
        setContentView(binding.root)
        store = ServerStore(this)
        discovery = ServerDiscovery(this)

        binding.scanButton.setOnClickListener {
            val opts = ScanOptions().apply {
                setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                setPrompt(getString(R.string.pair_scan_prompt))
                setBeepEnabled(false)
                setOrientationLocked(false)
            }
            scanLauncher.launch(opts)
        }

        binding.connectButton.setOnClickListener {
            startPairing(binding.urlInput.text?.toString().orEmpty(), binding.codeInput.text?.toString())
        }
    }

    override fun onStart() {
        super.onStart()
        discovery.start { found ->
            val key = "${found.host}:${found.httpsPort}"
            if (discovered.put(key, found) == null) {
                renderDiscovered()
            }
        }
    }

    override fun onStop() {
        super.onStop()
        discovery.stop()
    }

    private fun renderDiscovered() {
        binding.discoveredSection.visibility = if (discovered.isEmpty()) View.GONE else View.VISIBLE
        binding.discoveredList.removeAllViews()
        for (server in discovered.values) {
            val label = buildString {
                append(server.computerName ?: server.serviceName)
                append("  ·  ")
                append(server.host)
                append(":")
                append(server.httpsPort)
            }
            val btn = MaterialButton(this, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
                text = label
                isAllCaps = false
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = (8 * resources.displayMetrics.density).toInt() }
                setOnClickListener {
                    binding.urlInput.setText("https://${server.host}:${server.httpsPort}")
                    binding.codeInput.requestFocus()
                }
            }
            binding.discoveredList.addView(btn)
        }
    }

    private fun startPairing(rawUrl: String, manualCode: String?) {
        setBusy(true, getString(R.string.pair_working), error = false)
        io.execute {
            val outcome = runCatching {
                val target = PairingClient.parseInput(rawUrl, manualCode)
                PairingClient.pair(target)
            }
            runOnUiThread {
                outcome.onSuccess { server ->
                    store.save(server)
                    val intent = Intent(this, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
                    }
                    startActivity(intent)
                    finish()
                }.onFailure { err ->
                    setBusy(false, err.message ?: err.javaClass.simpleName, error = true)
                }
            }
        }
    }

    private fun setBusy(busy: Boolean, message: String?, error: Boolean) {
        binding.scanButton.isEnabled = !busy
        binding.connectButton.isEnabled = !busy
        binding.statusText.visibility = if (message.isNullOrBlank()) View.GONE else View.VISIBLE
        binding.statusText.text = message.orEmpty()
        binding.statusText.setTextColor(getColor(if (error) R.color.cd_error else R.color.cd_muted))
    }

    override fun onDestroy() {
        super.onDestroy()
        discovery.stop()
        io.shutdownNow()
    }
}
