package com.lakexlocalnote.electron.android

import android.os.SystemClock
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AssetSyncLifecycleTest {
    private class ResultCall(method: String, data: JSObject) : PluginCall(null, "AssetSync", "test", method, data) {
        val result = CompletableFuture<JSObject>()
        override fun resolve(data: JSObject) { result.complete(data) }
        override fun reject(msg: String) { result.completeExceptionally(IllegalStateException(msg)) }
    }

    private fun plugin(scenario: ActivityScenario<MainActivity>): AssetSyncPlugin {
        lateinit var current: AssetSyncPlugin
        scenario.onActivity { current = it.bridge.getPlugin("AssetSync").instance as AssetSyncPlugin }
        return current
    }

    private fun pool(plugin: AssetSyncPlugin): ThreadPoolExecutor {
        val field = AssetSyncPlugin::class.java.getDeclaredField("ioPool").apply { isAccessible = true }
        return field.get(plugin) as ThreadPoolExecutor
    }

    private fun workerCount(): Int = Thread.getAllStackTraces().keys.count { it.name == "LakeAssetSync-io" }

    private fun eventually(label: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 5_000
        while (!predicate() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(25)
        assertTrue(label, predicate())
    }

    @Test
    fun repeatedRecreationReleasesIdleWorkers() {
        val baseline = workerCount()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            repeat(3) { cycle ->
                val previous = plugin(scenario)
                val work = ResultCall("statLocal", JSObject().put("path", "note-assets/lifecycle-test"))
                previous.statLocal(work)
                work.result.get(5, TimeUnit.SECONDS)
                val running = workerCount()
                scenario.recreate()
                val stopped = pool(previous).awaitTermination(2, TimeUnit.SECONDS)
                Log.i("LakeAssetLifecycle", "idle cycle=$cycle before=$baseline running=$running after=${workerCount()} terminated=$stopped")
                assertTrue("old Activity workers should terminate", stopped)
                eventually("thread count should return to baseline") { workerCount() <= baseline }
                assertFalse(plugin(scenario) === previous)
            }
        }
    }

    @Test
    fun recreationDropsQueuedWorkAndKeepsCompletedAssetForRetry() {
        val releaseServer = CountDownLatch(1)
        val blockers = CountDownLatch(1)
        val original = "already-complete".toByteArray()
        val downloaded = "fresh-object".toByteArray()
        ServerSocket(0, 2, InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 10_000
            val serverTask = thread(isDaemon = true, name = "LakeAssetLifecycle-test-http") {
                repeat(2) { i ->
                    server.accept().use { socket ->
                        val request = socket.getInputStream().bufferedReader(Charsets.US_ASCII)
                        while (true) { if (request.readLine().isNullOrEmpty()) break }
                        val output = socket.getOutputStream()
                        val length = if (i == 0) 65_536 else downloaded.size
                        output.write("HTTP/1.1 200 OK\r\nContent-Length: $length\r\nConnection: close\r\n\r\n".toByteArray())
                        output.write(if (i == 0) ByteArray(8192) else downloaded)
                        output.flush()
                        if (i == 0) releaseServer.await(15, TimeUnit.SECONDS)
                    }
                }
            }
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                lateinit var target: File
                scenario.onActivity {
                    target = File(it.filesDir, "note-assets/lifecycle-test/download.bin")
                    target.parentFile!!.mkdirs()
                    target.writeBytes(original)
                }
                try {
                    fun configure(asset: AssetSyncPlugin) {
                        val call = ResultCall("configure", JSObject()
                            .put("endpoint", "http://127.0.0.1:${server.localPort}")
                            .put("region", "test")
                            .put("bucket", "test")
                            .put("accessKeyId", "synthetic")
                            .put("secretAccessKey", "synthetic")
                            .put("forcePathStyle", true))
                        asset.configure(call)
                        call.result.get(1, TimeUnit.SECONDS)
                    }
                    fun download(asset: AssetSyncPlugin): ResultCall {
                        val call = ResultCall("getFile", JSObject()
                            .put("key", "body")
                            .put("localKey", "note-assets/lifecycle-test/download.bin"))
                        asset.getFile(call)
                        return call
                    }
                    val old = plugin(scenario)
                    configure(old)
                    val oldCall = download(old)
                    val oldPool = pool(old)
                    eventually("first download enters atomic write") {
                        target.parentFile!!.listFiles()?.any { it.name.startsWith(".tmp-") && it.length() > 0 } == true
                    }
                    repeat(oldPool.maximumPoolSize - 1) {
                        oldPool.execute {
                            try { blockers.await() } catch (_: InterruptedException) { Thread.currentThread().interrupt() }
                        }
                    }
                    val queued = ResultCall("statLocal", JSObject().put("path", "note-assets/lifecycle-test"))
                    old.statLocal(queued)
                    assertEquals(1, oldPool.queue.size)

                    scenario.recreate()
                    val terminated = oldPool.awaitTermination(5, TimeUnit.SECONDS)
                    Log.i("LakeAssetLifecycle", "active terminated=$terminated queue=${oldPool.queue.size} active=${oldPool.activeCount} threads=${workerCount()}")
                    assertTrue("destroy should stop a socket waiting for more bytes", terminated)
                    assertEquals(0, oldPool.queue.size)
                    assertFalse("queued work should never run", queued.result.isDone)
                    assertFalse("destroyed Activity should not receive a result", oldCall.result.isDone)
                    assertArrayEquals(original, target.readBytes())
                    assertEquals(listOf("download.bin"), target.parentFile!!.list()!!.toList())

                    releaseServer.countDown()
                    val fresh = plugin(scenario)
                    configure(fresh)
                    assertEquals("ok", download(fresh).result.get(5, TimeUnit.SECONDS).getString("status"))
                    assertArrayEquals(downloaded, target.readBytes())
                } finally {
                    blockers.countDown()
                    releaseServer.countDown()
                    target.parentFile!!.deleteRecursively()
                }
            }
            serverTask.join(2_000)
        }
    }
}
