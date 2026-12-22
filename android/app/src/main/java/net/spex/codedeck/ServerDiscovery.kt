package net.spex.codedeck

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import java.net.Inet4Address
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

data class DiscoveredServer(
    val serviceName: String,
    val host: String,
    val httpsPort: Int,
    val plainPort: Int,
    val computerName: String?,
)

/**
 * Discovers CodeDeck desktop instances announced over mDNS (`_codedeck._tcp.`) in the local network
 * using Android's built-in NsdManager.
 */
class ServerDiscovery(context: Context) {
    private val nsd = context.applicationContext.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val main = Handler(Looper.getMainLooper())
    private val running = AtomicBoolean(false)
    private val resolving = AtomicBoolean(false)
    private val pending = ConcurrentLinkedQueue<NsdServiceInfo>()
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var onFound: ((DiscoveredServer) -> Unit)? = null

    fun start(listener: (DiscoveredServer) -> Unit) {
        val manager = nsd ?: return
        if (!running.compareAndSet(false, true)) return
        onFound = listener
        val dl = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                stop()
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onServiceLost(serviceInfo: NsdServiceInfo) {}
            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!running.get()) return
                pending.offer(serviceInfo)
                drainNext()
            }
        }
        discoveryListener = dl
        runCatching {
            manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, dl)
        }.onFailure {
            running.set(false)
            discoveryListener = null
        }
    }

    @Suppress("DEPRECATION")
    private fun drainNext() {
        val manager = nsd ?: return
        if (!running.get()) return
        if (!resolving.compareAndSet(false, true)) return
        val next = pending.poll()
        if (next == null) {
            resolving.set(false)
            return
        }
        runCatching {
            manager.resolveService(next, object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    resolving.set(false)
                    drainNext()
                }

                override fun onServiceResolved(info: NsdServiceInfo) {
                    val hostAddr = info.host?.let { addr ->
                        if (addr is Inet4Address) addr.hostAddress else addr.hostAddress
                    }
                    val port = info.port
                    if (!hostAddr.isNullOrBlank() && port > 0) {
                        val plain = info.attributes["plain"]
                            ?.toString(Charsets.UTF_8)
                            ?.toIntOrNull()
                            ?: (port + 1)
                        val computer = info.attributes["host"]
                            ?.toString(Charsets.UTF_8)
                            ?.takeIf { it.isNotBlank() }
                        val found = DiscoveredServer(
                            serviceName = info.serviceName,
                            host = hostAddr,
                            httpsPort = port,
                            plainPort = plain,
                            computerName = computer,
                        )
                        main.post { onFound?.invoke(found) }
                    }
                    resolving.set(false)
                    drainNext()
                }
            })
        }.onFailure {
            resolving.set(false)
        }
    }

    fun stop() {
        if (!running.compareAndSet(true, false)) return
        pending.clear()
        onFound = null
        val dl = discoveryListener
        discoveryListener = null
        if (dl != null) {
            runCatching { nsd?.stopServiceDiscovery(dl) }
        }
    }

    companion object {
        private const val SERVICE_TYPE = "_codedeck._tcp."
    }
}
