package expo.modules.cineboxplayer

import android.net.Uri
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import okhttp3.Response
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Uses the player's bounded range reader. Only the contiguous prefix reaches disk. */
@OptIn(UnstableApi::class)
class ParallelVideoDownload(private val progress: (Long, Long, Long, String) -> Unit) {
  @Volatile private var stopped = false
  @Volatile private var fallback = false
  @Volatile private var source: CineBoxHttpDataSource? = null
  private var total = 0L
  private var token: String? = null
  @Volatile private var written = 0L
  private var downloaded = 0L
  private var lastUpdate = 0L
  private var mime = ""

  fun stop() {
    stopped = true
    source?.cancelReads()
  }

  fun accepts(response: Response, start: Long, length: Long): Boolean {
    if (stopped) return false
    val range = response.header("Content-Range").orEmpty()
    val size = range.substringAfterLast('/').toLongOrNull() ?: -1L
    val end = minOf(start + length, size) - 1
    val tag = response.header("ETag").orEmpty()
    val identity = "range:$size:$tag"
    if (response.code != 206 || size <= start || length <= 0 ||
      range != "bytes $start-$end/$size" || response.body?.contentLength() != end - start + 1 ||
      !tag.startsWith('"') || tag != tag.trim() || !tag.endsWith('"') ||
      (token != null && token != identity) || response.header("Content-Encoding", "identity") != "identity"
    ) {
      fallback = true
      return false
    }
    if (total == 0L) {
      total = size
      token = identity
      mime = response.header("Content-Type").orEmpty()
    }
    return true
  }

  // The reader serializes slot updates. Measure incoming bytes, not bursts of buffered writes.
  fun received(count: Int) {
    downloaded += count
    val now = SystemClock.elapsedRealtime()
    if (!stopped && now - lastUpdate >= 450 && downloaded < total) {
      lastUpdate = now
      progress(written, total, downloaded, token!!)
    }
  }

  fun run(url: String, uri: String, headers: Map<String, String>, resume: String?, userAgent: String): Map<String, Any>? {
    val file = File(requireNotNull(Uri.parse(uri).path))
    val offset = if (resume == null) 0L else file.length()
    if (offset > 0) token = resume
    written = offset
    downloaded = offset
    val agent = headers.entries.firstOrNull { it.key.equals("User-Agent", true) }?.value ?: userAgent
    val reader = CineBoxHttpDataSource(
      CineBoxHttpDataSource.Factory.streamClient, agent,
      headers + ("Accept-Encoding" to "identity"), allowLinearSkip = false, lowMemory = false, download = this
    )
    source = reader
    try {
      if (stopped) return null
      reader.open(DataSpec.Builder().setUri(url).setPosition(offset).build())
      if (stopped) return null
      val buffer = ByteArray(65536)
      FileOutputStream(file, offset > 0).use { output ->
        while (!stopped) {
          val count = reader.read(buffer, 0, buffer.size)
          if (count < 0) break
          output.write(buffer, 0, count)
          written += count
        }
      }
      if (stopped || fallback || file.length() != total) return null
      return mapOf("uri" to uri, "status" to 200, "headers" to mapOf(
        "content-length" to total.toString(), "content-type" to mime
      ))
    } catch (e: IOException) {
      if (stopped || fallback) return null
      throw e
    } finally {
      reader.close()
      source = null
    }
  }
}
