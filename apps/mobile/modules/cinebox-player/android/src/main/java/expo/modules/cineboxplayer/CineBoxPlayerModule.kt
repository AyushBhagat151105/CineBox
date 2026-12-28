package expo.modules.cineboxplayer

import android.app.PictureInPictureParams
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Rational
import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

private const val DEFAULT_NET_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
private const val MAX_HTML_SNIPPET_BYTES = 32_768L
private const val MAX_PROBE_DRAIN_BYTES = 65_536L

class CineBoxPlayerModule : Module() {
  private val downloads = ConcurrentHashMap<String, ParallelVideoDownload>()

  private fun buildNetworkRequest(
    url: String,
    headers: Map<String, String>?,
    rangeHeader: String? = null
  ): Request {
    val builder = Request.Builder().url(url)
    var hasUserAgent = false
    headers?.forEach { (k, v) ->
      if (k.equals("Range", ignoreCase = true) && rangeHeader != null) return@forEach
      if (k.equals("User-Agent", ignoreCase = true)) hasUserAgent = true
      builder.header(k, v)
    }
    if (!hasUserAgent) {
      builder.header("User-Agent", DEFAULT_NET_USER_AGENT)
    }
    if (rangeHeader != null) {
      builder.header("Range", rangeHeader)
    }
    return builder.build()
  }

  override fun definition() = ModuleDefinition {
    Name("CineBoxPlayer")

    AsyncFunction("musicMetadata") Coroutine { source: String ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(source)
      require(uri.scheme == "content")
      withContext(Dispatchers.IO) {
        val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
          ?.use { if (it.moveToFirst()) it.getString(0) else null }
        val reader = MediaMetadataRetriever()
        try {
          reader.setDataSource(context, uri)
          mapOf(
            "name" to name,
            "title" to reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE),
            "artist" to reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)
          )
        } finally {
          reader.release()
        }
      }
    }

    Events("onPipModeChanged", "onPipAction", "onMediaKey", "onVideoDownloadProgress")

    OnCreate {
      CineBoxPipBridge.onPipModeChanged = { inPip ->
        sendEvent("onPipModeChanged", mapOf("isInPictureInPicture" to inPip))
      }
      CineBoxPipBridge.onPipAction = { action ->
        sendEvent("onPipAction", mapOf("action" to action))
      }
      CineBoxPipBridge.onMediaKey = { action, repeatCount ->
        sendEvent("onMediaKey", mapOf("action" to action, "repeatCount" to repeatCount))
      }
    }

    OnDestroy {
      downloads.values.forEach { it.stop() }
      CineBoxPipBridge.isPlayerActive = false
      CineBoxPipBridge.isPlaying = false
      CineBoxPipBridge.onPipModeChanged = null
      CineBoxPipBridge.onPipAction = null
      CineBoxPipBridge.onMediaKey = null
    }

    AsyncFunction("setPlayerActiveForPip") { active: Boolean, width: Int?, height: Int?, skipSeconds: Int? ->
      CineBoxPipBridge.isPlayerActive = active
      if (width != null && width > 0) CineBoxPipBridge.videoWidth = width
      if (height != null && height > 0) CineBoxPipBridge.videoHeight = height
      if (skipSeconds != null && skipSeconds > 0) CineBoxPipBridge.skipSeconds = skipSeconds
    }

    AsyncFunction("isPictureInPictureSupported") {
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction false
      val isTv = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
      !isTv && activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    }

    AsyncFunction("enterPictureInPicture") {
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction false
      val isTv = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
      if (isTv) return@AsyncFunction false

      val handled = CineBoxPipBridge.onEnterPipRequested?.invoke()
      if (handled == true) return@AsyncFunction true

      val w = CineBoxPipBridge.videoWidth.coerceAtLeast(16)
      val h = CineBoxPipBridge.videoHeight.coerceAtLeast(9)
      val ratio = (w.toFloat() / h.toFloat()).coerceIn(0.45f, 2.35f)
      val rational = Rational((ratio * 100).toInt(), 100)

      activity.runOnUiThread {
        try {
          val params = PictureInPictureParams.Builder()
            .setAspectRatio(rational)
            .build()
          activity.enterPictureInPictureMode(params)
        } catch (_: Throwable) {
        }
      }
      true
    }

    AsyncFunction("setKeepScreenOn") { enabled: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      activity.runOnUiThread {
        if (enabled) {
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
      }
      true
    }

    AsyncFunction("getWindowBrightness") {
      val activity = appContext.currentActivity ?: return@AsyncFunction -1.0
      val raw = activity.window.attributes.screenBrightness
      raw.toDouble()
    }

    AsyncFunction("setWindowBrightness") { brightness: Double ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val value = if (brightness < 0.0) {
        WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
      } else {
        brightness.toFloat().coerceIn(0.01f, 1.0f)
      }
      activity.runOnUiThread {
        val attrs = activity.window.attributes
        attrs.screenBrightness = value
        activity.window.attributes = attrs
      }
      true
    }

    AsyncFunction("getStreamVolume") {
      val context = appContext.reactContext ?: return@AsyncFunction 0.5
      val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return@AsyncFunction 0.5
      val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
      val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
      cur.toDouble() / max.toDouble()
    }

    AsyncFunction("setStreamVolume") { volume: Double ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return@AsyncFunction false
      val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
      val target = (volume.coerceIn(0.0, 1.0) * max).toInt()
      audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
      true
    }

    AsyncFunction("downloadVideo") { id: String, url: String, uri: String, headers: Map<String, String>, resume: String?, promise: Promise ->
      val task = ParallelVideoDownload { bytes, total, received, token ->
        sendEvent("onVideoDownloadProgress", mapOf(
          "id" to id, "bytes" to bytes.toDouble(), "total" to total.toDouble(),
          "received" to received.toDouble(), "resumeData" to token
        ))
      }
      downloads[id] = task
      CineBoxHttpDataSource.Factory.prefetchExecutor.execute {
        try {
          promise.resolve(task.run(url, uri, headers, resume, DEFAULT_NET_USER_AGENT))
        } catch (e: Exception) {
          promise.reject("ERR_VIDEO_DOWNLOAD", e.message, e)
        } finally {
          downloads.remove(id, task)
        }
      }
    }

    AsyncFunction("stopVideoDownload") { id: String ->
      downloads[id]?.stop()
    }

    AsyncFunction("probeStream") Coroutine { url: String, headers: Map<String, String>?, timeoutMs: Int? ->
      withContext(Dispatchers.IO) {
        val timeout = (timeoutMs ?: 3500).coerceIn(500, 30_000).toLong()
        val client = CineBoxHttpDataSource.Factory.streamClient.newBuilder()
          .callTimeout(timeout, TimeUnit.MILLISECONDS)
          .readTimeout(timeout, TimeUnit.MILLISECONDS)
          .build()
        val call = client.newCall(buildNetworkRequest(url, headers, "bytes=1-1"))
        try {
          call.execute().use { res ->
            val status = res.code
            val finalUrl = res.request.url.toString()
            val contentType = res.header("Content-Type") ?: ""
            val contentRange = res.header("Content-Range") ?: ""
            val acceptRanges = res.header("Accept-Ranges") ?: ""
            var htmlSnippet = ""
            var shouldCancel = status >= 400
            val body = res.body

            if (body != null) {
              val source = body.source()
              val contentLen = body.contentLength()
              if (status in 200..399 && contentType.contains("text/html", ignoreCase = true)) {
                source.request(MAX_HTML_SNIPPET_BYTES)
                val peekBytes = minOf(source.buffer.size, MAX_HTML_SNIPPET_BYTES)
                htmlSnippet = source.buffer.clone().readByteString(peekBytes).utf8()
                if (contentLen > MAX_HTML_SNIPPET_BYTES || source.request(MAX_HTML_SNIPPET_BYTES + 1)) {
                  shouldCancel = true
                } else {
                  source.buffer.clear()
                }
              } else if (status == 206) {
                if (contentLen > MAX_PROBE_DRAIN_BYTES || source.request(MAX_PROBE_DRAIN_BYTES + 1)) {
                  shouldCancel = true
                } else {
                  source.buffer.clear()
                }
              } else if (status in 200..299 && contentLen in 0L..MAX_PROBE_DRAIN_BYTES) {
                if (source.request(MAX_PROBE_DRAIN_BYTES + 1)) {
                  shouldCancel = true
                } else {
                  source.buffer.clear()
                }
              } else {
                shouldCancel = true
              }
            }

            if (shouldCancel) {
              call.cancel()
            }
            mapOf(
              "status" to status,
              "finalUrl" to finalUrl,
              "contentType" to contentType,
              "contentLength" to (body?.contentLength() ?: -1L).toDouble(),
              "contentRange" to contentRange,
              "acceptRanges" to acceptRanges,
              "htmlSnippet" to htmlSnippet
            )
          }
        } catch (e: IOException) {
          call.cancel()
          val timedOut =
            e is java.net.SocketTimeoutException || e is java.io.InterruptedIOException
          mapOf(
            "status" to 0,
            "finalUrl" to url,
            "contentType" to "",
            "contentRange" to "",
            "acceptRanges" to "",
            "htmlSnippet" to "",
            "timedOut" to timedOut,
            "error" to (e.message ?: "Network error")
          )
        }
      }
    }

    AsyncFunction("fetchText") Coroutine { url: String, headers: Map<String, String>?, timeoutMs: Int?, maxBytes: Int? ->
      withContext(Dispatchers.IO) {
        val timeout = (timeoutMs ?: 15_000).coerceIn(1000, 30_000).toLong()
        val cap = (maxBytes ?: 1_572_864).coerceIn(1024, 4_194_304)
        // Leave time for another address when the first route is unreachable.
        val client = CineBoxHttpDataSource.Factory.sharedClient.newBuilder()
          .dns(okhttp3.Dns.SYSTEM)
          .connectTimeout(minOf(2500L, timeout / 2), TimeUnit.MILLISECONDS)
          .callTimeout(timeout, TimeUnit.MILLISECONDS)
          .readTimeout(timeout, TimeUnit.MILLISECONDS)
          .build()
        val call = client.newCall(buildNetworkRequest(url, headers))
        call.execute().use { res ->
          val code = res.code
          if (!res.isSuccessful) {
            call.cancel()
            throw IOException("HTTP $code on $url")
          }
          val contentType = (res.header("Content-Type") ?: "").lowercase(Locale.ROOT)
          if (
            contentType.startsWith("video/") ||
              contentType.startsWith("audio/") ||
              contentType.startsWith("image/") ||
              contentType.contains("application/octet-stream") ||
              contentType.contains("matroska")
          ) {
            call.cancel()
            throw IOException("Refused binary response ($contentType) on $url")
          }
          val stream = res.body?.byteStream() ?: run {
            call.cancel()
            return@use ""
          }
          val out = ByteArrayOutputStream()
          val buf = ByteArray(8192)
          var total = 0
          while (total < cap) {
            val read = stream.read(buf, 0, minOf(buf.size, cap - total))
            if (read == -1) break
            out.write(buf, 0, read)
            total += read
          }
          call.cancel()
          out.toString(Charsets.UTF_8.name())
        }
      }
    }

    View(CineBoxPlayerView::class) {
      Events(
        "onProgress",
        "onPlaybackStateChanged",
        "onTracksChanged",
        "onVideoSizeChanged",
        "onError"
      )

      OnViewDestroys { view: CineBoxPlayerView ->
        view.releasePlayer()
      }

      AsyncFunction("loadSource") { view: CineBoxPlayerView,
                                      url: String,
                                      headers: Map<String, String>?,
                                      resumeMs: Double,
                                      subtitles: List<Map<String, Any>>?,
                                      preferredLanguage: String?,
                                      isSeekable: Boolean? ->
        view.loadSource(url, headers, resumeMs, subtitles, preferredLanguage, isSeekable ?: true)
      }

      AsyncFunction("play") { view: CineBoxPlayerView ->
        view.play()
      }

      AsyncFunction("pause") { view: CineBoxPlayerView ->
        view.pause()
      }

      AsyncFunction("seekTo") { view: CineBoxPlayerView, positionMs: Double ->
        view.seekTo(positionMs)
      }

      AsyncFunction("setPlaybackSpeed") { view: CineBoxPlayerView, speed: Double ->
        view.setPlaybackSpeed(speed)
      }

      AsyncFunction("setResizeMode") { view: CineBoxPlayerView, mode: String ->
        view.setResizeMode(mode)
      }

      AsyncFunction("selectAudioTrack") { view: CineBoxPlayerView, groupIndex: Int, trackIndex: Int ->
        view.selectAudioTrack(groupIndex, trackIndex)
      }

      AsyncFunction("selectSubtitleTrack") { view: CineBoxPlayerView, groupIndex: Int, trackIndex: Int ->
        view.selectSubtitleTrack(groupIndex, trackIndex)
      }

      AsyncFunction("addExternalSubtitle") { view: CineBoxPlayerView,
                                               url: String,
                                               mimeType: String?,
                                               language: String?,
                                               label: String? ->
        view.addExternalSubtitle(url, mimeType, language, label)
      }

      AsyncFunction("releasePlayer") { view: CineBoxPlayerView ->
        view.releasePlayer()
      }
    }
  }
}
