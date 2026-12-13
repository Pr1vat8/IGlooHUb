package com.igloohub.sender

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException

data class DiscoveredObsPc(
    val hostName: String,
    val ipAddress: String,
    val basePort: Int,
    val slots: Int
)

/**
 * Zero-config 5GHz LAN auto-discovery for the IglooHub OBS Studio plugin.
 * Broadcasts `IGLOOHUB_DISCOVER` to UDP 19000 and listens for `IGLOOHUB_OBS|<host>|<basePort>|<slots>`.
 */
object LanDiscovery {
    private const val DISCOVERY_PORT = 19000
    private val PROBE_BYTES = "IGLOOHUB_DISCOVER".toByteArray(Charsets.UTF_8)

    fun discover(timeoutMs: Int = 1200): DiscoveredObsPc? {
        var sock: DatagramSocket? = null
        try {
            sock = DatagramSocket().apply {
                broadcast = true
                soTimeout = timeoutMs
            }

            val targets = linkedSetOf<InetAddress>()
            targets.add(InetAddress.getByName("255.255.255.255"))

            // Add subnet broadcast addresses for all active IPv4 interfaces (e.g. 192.168.1.255)
            try {
                val ifaces = NetworkInterface.getNetworkInterfaces()
                while (ifaces != null && ifaces.hasMoreElements()) {
                    val iface = ifaces.nextElement()
                    if (!iface.isUp || iface.isLoopback) continue
                    for (ia in iface.interfaceAddresses) {
                        val bcast = ia.broadcast
                        if (bcast is Inet4Address) {
                            targets.add(bcast)
                        }
                    }
                }
            } catch (_: Exception) {}

            for (addr in targets) {
                try {
                    val pkt = DatagramPacket(PROBE_BYTES, PROBE_BYTES.size, addr, DISCOVERY_PORT)
                    sock.send(pkt)
                } catch (_: Exception) {}
            }

            val buf = ByteArray(256)
            val rx = DatagramPacket(buf, buf.size)
            val deadline = System.currentTimeMillis() + timeoutMs
            while (System.currentTimeMillis() < deadline) {
                try {
                    sock.receive(rx)
                    val msg = String(rx.data, 0, rx.length, Charsets.UTF_8).trim()
                    if (msg.startsWith("IGLOOHUB_OBS|")) {
                        val parts = msg.split("|")
                        val hostName = parts.getOrNull(1)?.ifBlank { "OBS-PC" } ?: "OBS-PC"
                        val basePort = parts.getOrNull(2)?.toIntOrNull() ?: 19001
                        val slots = parts.getOrNull(3)?.toIntOrNull() ?: 8
                        val ip = rx.address?.hostAddress ?: continue
                        return DiscoveredObsPc(hostName, ip, basePort, slots)
                    }
                } catch (_: SocketTimeoutException) {
                    break
                }
            }
        } catch (_: Exception) {
        } finally {
            try { sock?.close() } catch (_: Exception) {}
        }
        return null
    }
}
