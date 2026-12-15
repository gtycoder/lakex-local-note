package com.lakexlocalnote.electron.android

import android.util.Log
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.io.OutputStream
import java.io.InterruptedIOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * `localKey` 是**相对 filesDir 的完整资产路径**（261027 起）：
 *   lake 资产 = `note-assets/<id>/<file>`；小记图片 = `quick-notes/assets/<id>/<file>`。
 * 只允许落在两个资产根的 canonical 子树内；拒绝绝对路径、.. 与软链逃逸。
 * （旧版只认 note-assets 根 + 不含前缀的 `<id>/<file>`，小记图片因此没有原生上传/下载通道。）
 *
 * 261112 R1（Q21A）：校验实现**下沉到 [AssetPaths]** —— 与 AssetServer 共用同一份根清单/段过滤/
 * canonical 前缀校验，避免「HTTP 服务允许 staging、原生同步不允许」这类静默分叉。
 * 本函数保留名字与签名，既有调用点与单测无需改动；原生同步面不允许 staging（WRITE 语义）。
 */
internal fun resolveLocalAssetFile(filesRoot: File, localKey: String): File =
    AssetPaths.resolveAsset(filesRoot, localKey, AssetPaths.Mode.WRITE)

/**
 * 原生资产同步插件：S3 流式 GET/PUT + 本地文件读写，字节不过 WebView 桥。
 *
 * 设计：JS 只传「对象 key + 本地资产 key」，签名（SigV4）与网络/磁盘 IO 全在原生完成。
 * v3 端口契约：S3v3Remote.getToFile / putFromFile（原生流式钩子）+ S3v3DeviceStore.assetNativePath
 * （本地资产 key → 原生可读路径）；移动端实现这两个钩子即走原生流式，缺失时 JS 端口回退到字节/base64 路径。
 * （261029：旧的 S3Store.putObjectStream / SyncDbPort.openLocalAssetStream 已随 v2 端口类型删除。）
 */
@CapacitorPlugin(name = "AssetSync")
class AssetSyncPlugin : Plugin() {
    private data class Config(
        val endpoint: String,
        val region: String,
        val bucket: String,
        val accessKeyId: String,
        val secretAccessKey: String,
        val forcePathStyle: Boolean,
    )

    @Volatile
    private var config: Config? = null

    /**
     * Capacitor Android 把所有插件调用都 post 到同一条 HandlerThread（"CapacitorPlugins"），
     * 所以插件方法里做阻塞 IO 会把 20 个并发请求串行化：实测首拉资产只有约 6 文件/s。
     * 这里把 GET/PUT 的实际 IO 丢给独立线程池（方法本身立即返回、稍后 resolve/reject），
     * 让 JS 侧 20 并发真正并行。CapacitorHttp 也是同样的做法。
     */
    private val ioPool = Executors.newFixedThreadPool(16) { runnable ->
        Thread(runnable, "LakeAssetSync-io").apply { isDaemon = true }
    }

    private val activeConnections = ConcurrentHashMap.newKeySet<HttpURLConnection>()

    override fun handleOnDestroy() {
        ioPool.shutdownNow()
        // 线程中断不能唤醒阻塞的 socket read，主动断开每个在途请求。
        for (connection in activeConnections) runCatching { connection.disconnect() }
        config = null
        super.handleOnDestroy()
    }

    private fun enqueueIo(task: () -> Unit) {
        try {
            ioPool.execute { if (!ioPool.isShutdown) task() }
        } catch (_: RejectedExecutionException) {
            // Activity 已销毁，旧 WebView 不再接收回调。
        }
    }

    private fun resolveActive(call: PluginCall, result: JSObject) {
        if (!ioPool.isShutdown) call.resolve(result)
    }

    private fun rejectActive(call: PluginCall, message: String) {
        if (!ioPool.isShutdown) call.reject(message)
    }

    private fun ensureIoActive() {
        if (ioPool.isShutdown || Thread.currentThread().isInterrupted) {
            throw InterruptedIOException("AssetSync Activity destroyed")
        }
    }

    @PluginMethod
    fun configure(call: PluginCall) {
        val endpoint = call.getString("endpoint")
        val region = call.getString("region")
        val bucket = call.getString("bucket")
        val accessKeyId = call.getString("accessKeyId")
        val secretAccessKey = call.getString("secretAccessKey")
        if (endpoint.isNullOrEmpty() || region.isNullOrEmpty() || bucket.isNullOrEmpty()
            || accessKeyId.isNullOrEmpty() || secretAccessKey.isNullOrEmpty()
        ) {
            rejectActive(call, "incomplete S3 config")
            return
        }
        config = Config(endpoint, region, bucket, accessKeyId, secretAccessKey, call.getBoolean("forcePathStyle", false) ?: false)
        resolveActive(call, JSObject().put("ok", true))
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        resolveActive(call, JSObject().put("available", true))
    }

    /**
     * 原生整目录拷贝（261107）：创建副本时把 note-assets/{源}/ 一次拷到 note-assets/{副本}/。
     * 把 IO 放到 ioPool，字节完全不经过 WebView 桥（JS 只传两个目录 key）。
     * 目录 key 形如 `note-assets/<id>` / `quick-notes/assets/<id>`，复用 resolveLocalAssetFile 的越界防护。
     */
    @PluginMethod
    fun copyAssetDir(call: PluginCall) {
        val sourceDirKey = call.getString("sourceDir")
        val targetDirKey = call.getString("targetDir")
        if (sourceDirKey.isNullOrEmpty() || targetDirKey.isNullOrEmpty()) {
            rejectActive(call, "sourceDir/targetDir required")
            return
        }
        if (sourceDirKey == targetDirKey) {
            rejectActive(call, "source and target must differ")
            return
        }
        enqueueIo {
            try {
                val sourceDir = resolveLocalAssetFile(getContext().filesDir, "$sourceDirKey/__probe__").parentFile
                val targetDir = resolveLocalAssetFile(getContext().filesDir, "$targetDirKey/__probe__").parentFile
                if (sourceDir == null || targetDir == null) {
                    rejectActive(call, "invalid asset dir")
                    return@enqueueIo
                }
                // 源目录不存在 = 该笔记本来就没有资产（正常情况）⇒ 返回 0，不制造 plugin error 噪声。
                if (!sourceDir.isDirectory) {
                    resolveActive(call, JSObject().put("copied", 0).put("bytes", 0L))
                    return@enqueueIo
                }
                targetDir.mkdirs()
                var copied = 0
                var bytes = 0L
                sourceDir.listFiles()?.sortedBy { it.name }?.forEach { file ->
                    // M-03：残留过滤统一 AtomicFiles.isTemp（原只判 ".tmp" 结尾，认不出 ".tmp-*" 前缀残留）
                    if (!file.isFile || AtomicFiles.isTemp(file.name)) return@forEach
                    val destination = File(targetDir, file.name)
                    AtomicFiles.streamAtomic(destination, sync = false) { output ->
                        FileInputStream(file).use { input -> copyWhileActive(input, output) }
                    }
                    copied += 1
                    bytes += destination.length()
                }
                resolveActive(call, JSObject().put("copied", copied).put("bytes", bytes))
            } catch (error: Exception) {
                rejectActive(call, error.message ?: "copy failed")
            }
        }
    }

    /** PUT：把本地 note-assets/localKey 流式上传到 S3 key（IO 在 ioPool，避免插件单线程串行）。 */
    @PluginMethod
    fun putFile(call: PluginCall) {
        val key = call.getString("key")
        val localKey = call.getString("localKey")
        val cfg = config
        if (key.isNullOrEmpty() || localKey.isNullOrEmpty()) {
            rejectActive(call, "key/localKey required")
            return
        }
        if (cfg == null) {
            rejectActive(call, "not configured")
            return
        }
        enqueueIo { performPut(call, cfg, key, localKey) }
    }

    private fun performPut(call: PluginCall, cfg: Config, key: String, localKey: String) {
        try {
            val file = localAssetFile(localKey)
            if (!file.isFile) {
                rejectActive(call, "local asset missing: " + localKey)
                return
            }
            val size = file.length()
            val payloadHash = sha256File(file)
            val request = buildRequest(cfg, key)
            val now = utcNow()
            val headers = linkedMapOf(
                "host" to request.signHost,
                "x-amz-content-sha256" to payloadHash,
                "x-amz-date" to now.first,
            )
            val auth = AwsV4Signer.authorization(
                "PUT", request.path, "", headers, payloadHash, now.first, now.second,
                cfg.region, cfg.accessKeyId, cfg.secretAccessKey,
            )
            val conn = openConnection(request.url)
            val status = try {
                conn.requestMethod = "PUT"
                conn.doOutput = true
                conn.setFixedLengthStreamingMode(size)
                conn.setRequestProperty("x-amz-content-sha256", payloadHash)
                conn.setRequestProperty("x-amz-date", now.first)
                conn.setRequestProperty("Authorization", auth)
                FileInputStream(file).use { input -> conn.outputStream.use { out -> copyWhileActive(input, out) } }
                conn.responseCode
            } finally {
                closeConnection(conn)
            }
            if (status in 200..299) {
                resolveActive(call, JSObject().put("status", status).put("bytes", size))
            } else {
                rejectActive(call, "PUT failed: HTTP " + status)
            }
        } catch (e: Exception) {
            if (!ioPool.isShutdown) Log.e(TAG, "putFile failed: " + e.message, e)
            rejectActive(call, "PUT failed: " + e.message)
        }
    }

    /** GET：把 S3 key 流式下载到 note-assets/localKey，返回 size/sha256（IO 在 ioPool，避免插件单线程串行）。 */
    @PluginMethod
    fun getFile(call: PluginCall) {
        val key = call.getString("key")
        val localKey = call.getString("localKey")
        val cfg = config
        if (key.isNullOrEmpty() || localKey.isNullOrEmpty()) {
            rejectActive(call, "key/localKey required")
            return
        }
        if (cfg == null) {
            rejectActive(call, "not configured")
            return
        }
        val maxBytes = (call.getInt("maxBytes") ?: Int.MAX_VALUE).toLong()
        val expectedSize = call.getLong("expectedSize")
        val expectedSha256 = call.getString("expectedSha256")
        enqueueIo { performGet(call, cfg, key, localKey, maxBytes, expectedSize, expectedSha256) }
    }

    private fun performGet(
        call: PluginCall,
        cfg: Config,
        key: String,
        localKey: String,
        maxBytes: Long,
        expectedSize: Long?,
        expectedSha256: String?,
    ) {
        try {
            val dest = localAssetFile(localKey)
            val request = buildRequest(cfg, key)
            val now = utcNow()
            val emptyHash = EMPTY_PAYLOAD_SHA256
            val headers = linkedMapOf(
                "host" to request.signHost,
                "x-amz-content-sha256" to emptyHash,
                "x-amz-date" to now.first,
            )
            val auth = AwsV4Signer.authorization(
                "GET", request.path, "", headers, emptyHash, now.first, now.second,
                cfg.region, cfg.accessKeyId, cfg.secretAccessKey,
            )
            val conn = openConnection(request.url)
            var total = 0L
            var sha = ""
            try {
                conn.requestMethod = "GET"
                conn.setRequestProperty("x-amz-content-sha256", emptyHash)
                conn.setRequestProperty("x-amz-date", now.first)
                conn.setRequestProperty("Authorization", auth)
                val status = conn.responseCode
                if (status == 404) {
                    resolveActive(call, JSObject().put("status", 404))
                    return
                }
                if (status !in 200..299) {
                    rejectActive(call, "GET failed: HTTP " + status)
                    return
                }
                dest.parentFile?.mkdirs()
                val digest = MessageDigest.getInstance("SHA-256")
                // M-03：原子收尾收口 [AtomicFiles]（tmp 命名 / rename 重试 / 中断清理同源）。
                // 期望校验（可选）必须在收尾前做：不符抛 AbortWrite ⇒ 临时文件被清理、正式路径不动，
                // 绝不把坏字节落到正式路径。
                AtomicFiles.streamAtomic(dest, sync = false) { output ->
                    conn.inputStream.use { input ->
                        val buf = ByteArray(64 * 1024)
                        var n = input.read(buf)
                        while (n > 0) {
                            ensureIoActive()
                            total += n
                            if (total > maxBytes) throw Exception("object exceeds maxBytes (" + maxBytes + ")")
                            output.write(buf, 0, n)
                            digest.update(buf, 0, n)
                            n = input.read(buf)
                        }
                    }
                    ensureIoActive()
                    sha = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xFF) }
                    val sizeMismatch = expectedSize != null && expectedSize != total
                    val hashMismatch = expectedSha256 != null && !expectedSha256.equals(sha, ignoreCase = true)
                    if (sizeMismatch || hashMismatch) throw AtomicFiles.AbortWrite("corrupt")
                }
            } catch (corrupt: AtomicFiles.AbortWrite) {
                resolveActive(call, JSObject().put("status", "corrupt").put("size", total).put("sha256", sha))
                return
            } finally {
                closeConnection(conn)
            }
            resolveActive(call, JSObject().put("status", "ok").put("size", total).put("sha256", sha))
        } catch (e: Exception) {
            if (!ioPool.isShutdown) Log.e(TAG, "getFile failed: " + e.message, e)
            rejectActive(call, "GET failed: " + e.message)
        }
    }

    /** 列出某笔记本地资产目录（原生算 size+sha256），供 listLocalAssets 免 base64 读盘。 */
    @PluginMethod
    fun listAssets(call: PluginCall) {
        val noteId = call.getString("noteId")
        if (noteId.isNullOrEmpty()) {
            rejectActive(call, "noteId required")
            return
        }
        try {
            val dir = File(File(getContext().filesDir, "note-assets"), noteId)
            val arr = JSArray()
            if (dir.isDirectory) {
                for (f in dir.listFiles() ?: emptyArray()) {
                    if (!f.isFile) continue
                    val obj = JSObject()
                    obj.put("filename", f.name)
                    obj.put("size", f.length())
                    obj.put("hash", sha256File(f))
                    arr.put(obj)
                }
            }
            resolveActive(call, JSObject().put("assets", arr))
        } catch (e: Exception) {
            Log.e(TAG, "listAssets failed: " + e.message, e)
            rejectActive(call, "listAssets failed: " + e.message)
        }
    }

    /**
     * 一次性列出全部本地资产名（261026 首拉提速）：note-assets/<noteId>/<file> 与
     * quick-notes/assets/<noteId>/<file>。只返回文件名（不 hash），供同步做「本地差集」：
     * 首拉 2k 篇时把 2k 次 readdir 桥调用压成 1 次。
     */
    @PluginMethod
    fun listAllAssets(call: PluginCall) {
        enqueueIo {
            try {
                val notes = JSObject()
                val noteRoot = File(getContext().filesDir, "note-assets")
                for (dir in noteRoot.listFiles() ?: emptyArray()) {
                    if (!dir.isDirectory) continue
                    val arr = JSArray()
                    for (f in dir.listFiles() ?: emptyArray()) if (f.isFile && !AtomicFiles.isTemp(f.name)) arr.put(f.name)
                    notes.put(dir.name, arr)
                }
                val quick = JSObject()
                val quickRoot = File(getContext().filesDir, "quick-notes/assets")
                for (dir in quickRoot.listFiles() ?: emptyArray()) {
                    if (!dir.isDirectory) continue
                    val arr = JSArray()
                    for (f in dir.listFiles() ?: emptyArray()) if (f.isFile && !AtomicFiles.isTemp(f.name)) arr.put(f.name)
                    quick.put(dir.name, arr)
                }
                resolveActive(call, JSObject().put("notes", notes).put("quickNotes", quick))
            } catch (e: Exception) {
                Log.e(TAG, "listAllAssets failed: " + e.message, e)
                rejectActive(call, "listAllAssets failed: " + e.message)
            }
        }
    }

    /**
     * 本地资产目录「文件名→大小」（261027）：只 stat、不读内容、不算 hash。
     * 保存文档时孤儿登记只需要 size；旧实现为拿 size 把整份附件读回 JS（25MB 附件 × N 就是几十 MB 桥流量）。
     */
    @PluginMethod
    fun statLocal(call: PluginCall) {
        val dir = resolveAssetFsPath(call.getString("path"))
        if (dir == null) {
            rejectActive(call, "非法资产路径")
            return
        }
        enqueueIo {
            try {
                val arr = JSArray()
                if (dir.isDirectory) {
                    for (f in dir.listFiles() ?: emptyArray()) {
                        if (!f.isFile) continue
                        if (AtomicFiles.isTemp(f.name)) continue
                        arr.put(JSObject().put("name", f.name).put("size", f.length()))
                    }
                }
                resolveActive(call, JSObject().put("files", arr))
            } catch (e: Exception) {
                Log.e(TAG, "statLocal failed: " + e.message, e)
                rejectActive(call, "statLocal failed: " + e.message)
            }
        }
    }

    /**
     * 本地资产文件读写/删除/列目录（261026）：把移动端资产文件操作从 @capacitor/filesystem 全原生化。
     * path 只接受 note-assets/... 或 quick-notes/assets/...（与 resolveLocalAssetFile 同口径）；data 为 base64。
     * 261112 R1：校验统一在 [AssetPaths]（本方法只做「非法 ⇒ null」的适配）。
     */
    private fun resolveAssetFsPath(relative: String?): File? {
        if (relative.isNullOrBlank()) return null
        return try {
            AssetPaths.resolveAsset(getContext().filesDir, relative, AssetPaths.Mode.WRITE)
        } catch (e: Exception) {
            null
        }
    }

    // 原子写（tmp 命名 / fsync / rename 重试 / 中断清理）收口到 [AtomicFiles]（M-03，审计 03-mobile）。

    @PluginMethod
    fun writeLocal(call: PluginCall) {
        val target = resolveAssetFsPath(call.getString("path")) ?: run { rejectActive(call, "非法资产路径"); return }
        val data = call.getString("data") ?: run { rejectActive(call, "data 必填"); return }
        enqueueIo {
            try {
                val bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT)
                AtomicFiles.writeAtomic(target, bytes)
                resolveActive(call, JSObject().put("size", target.length()))
            } catch (e: Exception) {
                Log.e(TAG, "writeLocal failed: " + e.message, e)
                rejectActive(call, "writeLocal failed: " + e.message)
            }
        }
    }

    @PluginMethod
    fun readLocal(call: PluginCall) {
        val target = resolveAssetFsPath(call.getString("path")) ?: run { rejectActive(call, "非法资产路径"); return }
        val limit = call.getInt("maxBytes")
        if (limit != null && limit < 0) { rejectActive(call, "读取预算无效"); return }
        enqueueIo {
            try {
                if (!target.isFile) {
                    resolveActive(call, JSObject().put("exists", false))
                    return@enqueueIo
                }
                val bytes = if (limit == null) target.readBytes() else FileInputStream(target).use { input ->
                    val size = input.channel.size()
                    if (size > limit) return@use null
                    val buffer = ByteArray(size.toInt())
                    java.io.DataInputStream(input).readFully(buffer)
                    if (input.read() < 0) buffer else null
                }
                if (bytes == null) {
                    resolveActive(call, JSObject().put("exists", true).put("tooLarge", true))
                    return@enqueueIo
                }
                resolveActive(call, JSObject().put("exists", true).put("data", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)))
            } catch (e: Exception) {
                rejectActive(call, "readLocal failed: " + e.message)
            }
        }
    }

    /** 261214：一次列出所有小记资产目录（{ id: [filenames] }），JS 只做差集，避免逐篇过桥。 */
    @PluginMethod
    fun scanQuickAssetDirs(call: PluginCall) {
        enqueueIo {
            try {
                val root = File(File(getContext().filesDir, "quick-notes/assets"), "")
                val dirs = JSObject()
                if (root.isDirectory) {
                    for (dir in root.listFiles() ?: emptyArray()) {
                        if (!dir.isDirectory) continue
                        val arr = JSArray()
                        for (f in dir.listFiles() ?: emptyArray()) {
                            if (f.isFile && !AtomicFiles.isTemp(f.name)) arr.put(f.name)
                        }
                        dirs.put(dir.name, arr)
                    }
                }
                resolveActive(call, JSObject().put("dirs", dirs))
            } catch (e: Exception) {
                rejectActive(call, "scanQuickAssetDirs failed: " + e.message)
            }
        }
    }

    /** 只有路径已不存在时才视为幂等完成；目录或文件系统错误要回传给调用方。 */
    private fun deleteLocalAsset(target: File): Boolean {
        try {
            val mode = android.system.Os.lstat(target.path).st_mode
            if (!android.system.OsConstants.S_ISREG(mode)) throw java.io.IOException("资产不是普通文件")
            android.system.Os.remove(target.path)
            return true
        } catch (e: android.system.ErrnoException) {
            if (e.errno == android.system.OsConstants.ENOENT) return false
            throw e
        }
    }

    /** 261214：批量删除本地资产文件（一次桥往返；路径与 removeLocal 同口径）。 */
    @PluginMethod
    fun removeMany(call: PluginCall) {
        val paths = call.getArray("paths") ?: run { rejectActive(call, "paths required"); return }
        val keys = mutableListOf<String>()
        for (i in 0 until paths.length()) {
            val key = paths.getString(i)
            if (!key.isNullOrEmpty()) keys.add(key)
        }
        enqueueIo {
            try {
                var deleted = 0
                for (key in keys) {
                    val target = resolveAssetFsPath(key) ?: throw IllegalArgumentException("非法资产路径")
                    if (deleteLocalAsset(target)) deleted++
                }
                resolveActive(call, JSObject().put("deleted", deleted))
            } catch (e: Exception) {
                rejectActive(call, "removeMany failed: " + e.message)
            }
        }
    }

    @PluginMethod
    fun removeLocal(call: PluginCall) {
        val target = resolveAssetFsPath(call.getString("path")) ?: run { rejectActive(call, "非法资产路径"); return }
        enqueueIo {
            try {
                val deleted = deleteLocalAsset(target)
                resolveActive(call, JSObject().put("ok", true).put("deleted", deleted))
            } catch (e: Exception) {
                rejectActive(call, "removeLocal failed: " + e.message)
            }
        }
    }

    @PluginMethod
    fun listLocal(call: PluginCall) {
        val target = resolveAssetFsPath(call.getString("path")?.trimEnd('/')) ?: run {
            rejectActive(call, "非法资产目录")
            return
        }
        enqueueIo {
            try {
                val arr = JSArray()
                if (target.isDirectory) for (f in target.listFiles() ?: emptyArray()) if (f.isFile && !AtomicFiles.isTemp(f.name)) arr.put(f.name)
                resolveActive(call, JSObject().put("files", arr))
            } catch (e: Exception) {
                rejectActive(call, "listLocal failed: " + e.message)
            }
        }
    }

    /** 某条小记的本地图片清单（filename/size/sha256；quick-notes/assets/<id>）。 */
    @PluginMethod
    fun listQuickAssets(call: PluginCall) {
        val noteId = call.getString("noteId")
        if (noteId.isNullOrEmpty()) { rejectActive(call, "noteId required"); return }
        enqueueIo {
            try {
                val dir = File(File(getContext().filesDir, "quick-notes/assets"), noteId)
                val arr = JSArray()
                if (dir.isDirectory) {
                    for (f in dir.listFiles() ?: emptyArray()) {
                        if (!f.isFile) continue
                        val obj = JSObject()
                        obj.put("filename", f.name)
                        obj.put("size", f.length())
                        obj.put("hash", sha256File(f))
                        arr.put(obj)
                    }
                }
                resolveActive(call, JSObject().put("assets", arr))
            } catch (e: Exception) {
                Log.e(TAG, "listQuickAssets failed: " + e.message, e)
                rejectActive(call, "listQuickAssets failed: " + e.message)
            }
        }
    }

    /**
     * 列出某笔记资源目录里的图片（只返回 filename/size，**不计算 sha256**）。
     * 供 AI 图片选择器用：listAssets 会给每个文件算 sha256，附件多时会明显卡。
     */
    @PluginMethod
    fun listImageAssets(call: PluginCall) {
        val noteId = call.getString("noteId")
        if (noteId.isNullOrEmpty()) {
            rejectActive(call, "noteId required")
            return
        }
        try {
            val dir = File(File(getContext().filesDir, "note-assets"), noteId)
            val arr = JSArray()
            val imageExtensions = setOf("png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif")
            if (dir.isDirectory) {
                for (f in dir.listFiles() ?: emptyArray()) {
                    if (!f.isFile) continue
                    val extension = f.name.substringAfterLast('.', "").lowercase()
                    if (extension !in imageExtensions) continue
                    val obj = JSObject()
                    obj.put("filename", f.name)
                    obj.put("size", f.length())
                    arr.put(obj)
                }
            }
            resolveActive(call, JSObject().put("assets", arr))
        } catch (e: Exception) {
            Log.e(TAG, "listImageAssets failed: " + e.message, e)
            rejectActive(call, "listImageAssets failed: " + e.message)
        }
    }

    /**
     * 远程图片「原生长下载」（261114 三批）：URL → 直接落盘为 assets 文件，**字节完全不过 WebView 桥**。
     *
     * 为什么不做 CapacitorHttp/fetch 再 uploadResource：WebView fetch 受 CORS + 页面 CSP 限制（Android CSP
     * 只放行 localhost/S3），CapacitorHttp 又会把整张图 base64 过一次桥（大图内存/耗时都差）。
     * 与桌面主进程下载同口径：逐跳 SSRF 校验、5 跳重定向、25MiB 上限、text/html 拒绝、魔数嗅探、
     * 临时文件 + rename 原子落盘、默认 3 次尝试（5xx/408/425/429/403 才重试，4xx 永久失败）。
     * 返回只含 filename/size/mimeType；canonical URL 由 JS 侧按同一路径规则拼。
     */
    @PluginMethod
    fun downloadRemoteAsset(call: PluginCall) {
        val url = call.getString("url")
        val noteId = call.getString("noteId")
        if (url.isNullOrEmpty() || noteId.isNullOrEmpty()) {
            rejectActive(call, "url/noteId required")
            return
        }
        val space = call.getString("space") ?: "note"
        val timeoutMs = (call.getInt("timeoutMs") ?: 15_000).coerceIn(1_000, 60_000)
        val maxAttempts = (call.getInt("maxAttempts") ?: 3).coerceIn(1, 5)
        enqueueIo { performRemoteDownload(call, url, noteId, space, timeoutMs, maxAttempts) }
    }

/** 永久失败：地址不可用 / 反盗链网页 / 超限 / 非图片，重试没有意义。 */
    private class PermanentFetchException(message: String) : Exception(message)

    private fun performRemoteDownload(call: PluginCall, url: String, noteId: String, space: String, timeoutMs: Int, maxAttempts: Int) {
        var lastError: String? = null
        for (attempt in 1..maxAttempts) {
            try {
                resolveActive(call, fetchRemoteAssetToDisk(url, noteId, space, timeoutMs))
                return
            } catch (e: PermanentFetchException) {
                rejectActive(call, e.message ?: "下载失败")
                return
            } catch (e: Exception) {
                if (ioPool.isShutdown || Thread.currentThread().isInterrupted) return
                lastError = e.message ?: "网络错误"
                Log.w(TAG, "downloadRemoteAsset attempt " + attempt + " failed: " + lastError)
                if (attempt < maxAttempts) {
                    try { Thread.sleep(attempt * 500L) } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        return
                    }
                }
            }
        }
        rejectActive(call, lastError ?: "下载失败")
    }

    private fun fetchRemoteAssetToDisk(url: String, noteId: String, space: String, timeoutMs: Int): JSObject {
        var current = url
        // 261209：少数派（cdnfile.sspai.com）等 CDN 的防盗链只认「有没有 Referer」，不带就 403。
        // 这里用图片域名自身 origin 作 Referer（实测 cdnfile.sspai.com 放行）；仍 403 时退回不带，
        // 保持改前能下载的站点行为不变。桌面端候选更多一档「站点根」（见 src/core/imageReferer.ts）。
        var useReferer = true
        for (hop in 0..RemoteAssetRules.MAX_REDIRECTS) {
            val uri = try { URI(current) } catch (_: Exception) { throw PermanentFetchException("资源地址无效") }
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") throw PermanentFetchException("图片地址仅支持 HTTP 或 HTTPS")
            val host = uri.host ?: throw PermanentFetchException("资源地址无效")
            if (RemoteAssetRules.isForbiddenHost(host)) throw PermanentFetchException("不允许下载本机或私网地址")
            val conn = openConnection(current)
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = timeoutMs
                conn.readTimeout = timeoutMs
                conn.requestMethod = "GET"
                conn.setRequestProperty("User-Agent", REMOTE_DOWNLOAD_USER_AGENT)
                conn.setRequestProperty("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
                conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
                if (useReferer) {
                    val refererScheme = uri.scheme?.lowercase() ?: "https"
                    conn.setRequestProperty("Referer", refererScheme + "://" + host + "/")
                }
                val status = conn.responseCode
                // 带 Referer 仍 403 ⇒ 同一地址立刻退回不带 Referer（不额外占 attempt 预算）
                if (status == 403 && useReferer) {
                    useReferer = false
                    continue
                }
                if (RemoteAssetRules.isRedirect(status)) {
                    val location = conn.getHeaderField("Location")
                    if (location.isNullOrEmpty()) throw PermanentFetchException("重定向缺少目标地址")
                    current = URL(URL(current), location).toString()
                    continue
                }
                if (status !in 200..299) {
                    if (RemoteAssetRules.isRetryableStatus(status)) throw Exception("HTTP " + status)
                    throw PermanentFetchException("下载失败: HTTP " + status + "（该地址不可用，不再重试）")
                }
                val contentType = (conn.contentType ?: "").lowercase()
                if (RemoteAssetRules.isHtmlContentType(contentType)) {
                    throw PermanentFetchException("目标地址返回的是网页而不是图片（可能被防盗链拦截或需要登录）")
                }
                if (conn.contentLengthLong > RemoteAssetRules.MAX_BYTES) throw PermanentFetchException("图片超过 25 MiB")
                val dirKey = if (space == "quick-notes") AssetPaths.QUICK_ASSETS_ROOT + "/" + noteId else AssetPaths.LAKE_ROOT + "/" + noteId
                val dir = AssetPaths.resolveAsset(getContext().filesDir, dirKey + "/__probe__", AssetPaths.Mode.WRITE).parentFile
                    ?: throw Exception("资产目录无效")
                if (!dir.exists() && !dir.mkdirs()) throw Exception("资产目录创建失败")
                conn.inputStream.use { input ->
                    // M-03：先嗅探头部再定文件名（命名由内容决定），原子收尾收口 [AtomicFiles]。
                    val head = ByteArray(16)
                    var headLen = 0
                    while (headLen < head.size) {
                        ensureIoActive()
                        val n = input.read(head, headLen, head.size - headLen)
                        if (n <= 0) break
                        headLen += n
                    }
                    if (headLen <= 0) throw Exception("响应无内容")
                    val sniffed = RemoteAssetRules.sniffMagic(head)
                        ?: throw PermanentFetchException("仅支持 PNG、JPEG、GIF、WebP 和 AVIF 图片")
                    val filename = RemoteAssetRules.assetFilename(sniffed.extension, RemoteAssetRules.randomHex4())
                    val target = AssetPaths.resolveAsset(getContext().filesDir, dirKey + "/" + filename, AssetPaths.Mode.WRITE)
                    var total = 0L
                    AtomicFiles.streamAtomic(target, sync = false) { output ->
                        output.write(head, 0, headLen)
                        total = headLen.toLong()
                        val buf = ByteArray(64 * 1024)
                        var n = input.read(buf)
                        while (n > 0) {
                            ensureIoActive()
                            total += n
                            if (total > RemoteAssetRules.MAX_BYTES) throw PermanentFetchException("图片超过 25 MiB")
                            output.write(buf, 0, n)
                            n = input.read(buf)
                        }
                        ensureIoActive()
                    }
                    return JSObject().put("filename", filename).put("size", total).put("mimeType", sniffed.mimeType)
                }
            } finally {
                closeConnection(conn)
            }
        }
        throw PermanentFetchException("重定向次数过多")
    }

    private data class SignedRequest(val url: String, val path: String, val signHost: String)

    private fun buildRequest(cfg: Config, key: String): SignedRequest {
        val ep = URI(cfg.endpoint)
        val scheme = ep.scheme ?: "https"
        val host = ep.host ?: throw Exception("invalid endpoint")
        val port = ep.port
        val encodedKey = key.split("/").joinToString("/") { AwsV4Signer.encodeRfc3986(it) }
        val path: String
        val requestHost: String
        if (cfg.forcePathStyle) {
            path = "/" + AwsV4Signer.encodeRfc3986(cfg.bucket) + "/" + encodedKey
            requestHost = host
        } else {
            path = "/" + encodedKey
            requestHost = cfg.bucket + "." + host
        }
        val signHost = if (port > 0) requestHost + ":" + port else requestHost
        val url = scheme + "://" + signHost + path
        return SignedRequest(url, path, signHost)
    }

    private fun openConnection(url: String): HttpURLConnection {
        ensureIoActive()
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 120_000
        conn.readTimeout = 120_000
        activeConnections.add(conn)
        try {
            ensureIoActive()
        } catch (error: InterruptedIOException) {
            closeConnection(conn)
            throw error
        }
        return conn
    }

    private fun closeConnection(conn: HttpURLConnection) {
        try { conn.disconnect() } finally { activeConnections.remove(conn) }
    }

    private fun copyWhileActive(input: InputStream, output: OutputStream) {
        val buffer = ByteArray(64 * 1024)
        var count = input.read(buffer)
        while (count > 0) {
            ensureIoActive()
            output.write(buffer, 0, count)
            count = input.read(buffer)
        }
        ensureIoActive()
    }

    private fun localAssetFile(localKey: String): File = resolveLocalAssetFile(getContext().filesDir, localKey)

    private fun sha256File(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { input ->
            val buf = ByteArray(64 * 1024)
            var n = input.read(buf)
            while (n > 0) {
                ensureIoActive()
                digest.update(buf, 0, n)
                n = input.read(buf)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xFF) }
    }

    private fun utcNow(): Pair<String, String> {
        val now = Date()
        val amz = SimpleDateFormat("yyyyMMdd'T'HHmmss'Z'", Locale.US)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(now)
        val date = SimpleDateFormat("yyyyMMdd", Locale.US)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(now)
        return amz to date
    }

    private companion object {
        const val TAG = "LakeAssetSync"
        const val EMPTY_PAYLOAD_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        const val REMOTE_DOWNLOAD_USER_AGENT = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
    }
}
