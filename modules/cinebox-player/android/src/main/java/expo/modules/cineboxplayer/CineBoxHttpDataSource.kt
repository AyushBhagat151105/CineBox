package expo.modules.cineboxplayer

import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit

private const val MAX_BLIND_SKIP_BYTES = 262_144L
private const val MAX_TRANSIENT_HTTP_RETRIES = 2

/**
 * Shared OkHttp-backed DataSource for Media3 with HTTP/2 multiplexing, connection pooling,
 * and fast fail when an upstream HTTP 200 server ignores Range requests on large byte offsets
 * (preventing multi-gigabyte skip loops on non-seekable MKV streams).
 */
@OptIn(UnstableApi::class)
class CineBoxHttpDataSource(
  private val client: OkHttpClient,
  private val userAgent: String,
  private val defaultHeaders: Map<String, String>,
  private val allowLinearSkip: Boolean
) : BaseDataSource(/* isNetwork= */ true) {

  class Factory(
    private val userAgent: String,
    private val defaultHeaders: Map<String, String> = emptyMap(),
    private val allowLinearSkip: Boolean = false
  ) : DataSource.Factory {
    override fun createDataSource(): DataSource {
      return CineBoxHttpDataSource(sharedClient, userAgent, defaultHeaders, allowLinearSkip)
    }

    companion object {
      internal val sharedClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
          .connectionPool(ConnectionPool(6, 5, TimeUnit.MINUTES))
          .connectTimeout(15, TimeUnit.SECONDS)
          .readTimeout(20, TimeUnit.SECONDS)
          .writeTimeout(15, TimeUnit.SECONDS)
          .followRedirects(true)
          .followSslRedirects(true)
          .retryOnConnectionFailure(true)
          .build()
      }
    }
  }

  private var currentDataSpec: DataSpec? = null
  private var response: Response? = null
  private var responseStream: InputStream? = null
  private var opened = false
  private var bytesToSkip = 0L
  private var bytesRemaining = C.LENGTH_UNSET.toLong()
  private var bytesRead = 0L
  private var responseHeadersMap: Map<String, List<String>> = emptyMap()

  override fun open(dataSpec: DataSpec): Long {
    this.currentDataSpec = dataSpec
    this.bytesRead = 0L
    this.bytesToSkip = 0L
    transferInitializing(dataSpec)

    val host = dataSpec.uri.host?.lowercase().orEmpty()
    val isWorkersHost = host.contains("workers.dev")
    val hasReferer =
      defaultHeaders.keys.any { it.equals("Referer", ignoreCase = true) } ||
        dataSpec.httpRequestHeaders.keys.any { it.equals("Referer", ignoreCase = true) }

    var forceZeroToEndRange =
      isWorkersHost && dataSpec.position == 0L && dataSpec.length == C.LENGTH_UNSET.toLong()
    var stripReferer = false
    var executed: Response? = null
    var lastCode = 0

    for (attempt in 0..MAX_TRANSIENT_HTTP_RETRIES) {
      val request = buildRequest(dataSpec, forceZeroToEndRange, stripReferer)
      val attemptResponse = try {
        client.newCall(request).execute()
      } catch (e: IOException) {
        throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
      }

      lastCode = attemptResponse.code
      if (attemptResponse.isSuccessful && attemptResponse.body != null) {
        executed = attemptResponse
        break
      }

      attemptResponse.close()

      val isTransient =
        lastCode == 403 || lastCode == 502 || lastCode == 503 || lastCode == 504 ||
          (lastCode == 416 && forceZeroToEndRange)
      if (!isTransient || attempt >= MAX_TRANSIENT_HTTP_RETRIES) {
        val errorCode = if (lastCode == 416) {
          PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE
        } else if (lastCode == 404 || lastCode == 410) {
          PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND
        } else {
          PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS
        }
        throw DataSourceException(IOException("HTTP status $lastCode"), errorCode)
      }

      if (lastCode == 416 && forceZeroToEndRange) {
        forceZeroToEndRange = false
      } else if (lastCode == 403 && dataSpec.position == 0L && dataSpec.length == C.LENGTH_UNSET.toLong()) {
        // Cloudflare Google Drive workers often succeed with Range: bytes=0- when plain GET hits a throttled node.
        forceZeroToEndRange = true
        if (!isWorkersHost && hasReferer) {
          stripReferer = true
        }
      }

      try {
        Thread.sleep(150L * (attempt + 1))
      } catch (ie: InterruptedException) {
        Thread.currentThread().interrupt()
        throw DataSourceException(ie, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
      }
    }

    val validResponse = executed
      ?: throw DataSourceException(IOException("HTTP status $lastCode"), PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)

    response = validResponse
    responseHeadersMap = validResponse.headers.toMultimap()
    val code = validResponse.code
    val body = validResponse.body
      ?: throw DataSourceException(IOException("Empty response body"), PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)

    val contentRangeHeader = validResponse.header("Content-Range")
    val hasPartialContent = code == 206 && !contentRangeHeader.isNullOrBlank()

    // Guard against unseekable HTTP 200 servers (e.g. video-downloads.googleusercontent.com) ignoring
    // Range requests: abort immediately instead of downloading gigabytes just to seek to MKV Cues.
    if (!allowLinearSkip && dataSpec.position > MAX_BLIND_SKIP_BYTES && !hasPartialContent) {
      closeConnectionQuietly()
      throw DataSourceException(
        IOException("Server ignored Range request (HTTP $code at offset ${dataSpec.position})"),
        PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE
      )
    }

    bytesToSkip = if (!hasPartialContent && dataSpec.position > 0L) dataSpec.position else 0L

    Log.d("CineBoxHttp", "open id=${System.identityHashCode(this)} offset=${dataSpec.position} http=$code skip=$bytesToSkip")
    val contentLen = body.contentLength()
    val resolvedLength = if (dataSpec.length != C.LENGTH_UNSET.toLong()) {
      dataSpec.length
    } else if (contentLen >= 0L) {
      (contentLen - bytesToSkip).coerceAtLeast(0L)
    } else {
      C.LENGTH_UNSET.toLong()
    }

    bytesRemaining = resolvedLength
    responseStream = body.byteStream()
    opened = true
    transferStarted(dataSpec)
    return bytesRemaining
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    val stream = responseStream ?: return C.RESULT_END_OF_INPUT

    return try {
      skipIfNeeded(stream)
      if (bytesRemaining == 0L) return C.RESULT_END_OF_INPUT

      val bytesToRead = if (bytesRemaining == C.LENGTH_UNSET.toLong()) {
        length
      } else {
        minOf(length.toLong(), bytesRemaining).toInt()
      }

      val read = stream.read(buffer, offset, bytesToRead)
      if (read == -1) {
        return C.RESULT_END_OF_INPUT
      }

      if (bytesRemaining != C.LENGTH_UNSET.toLong()) {
        bytesRemaining -= read
      }
      bytesRead += read
      bytesTransferred(read)
      read
    } catch (e: IOException) {
      throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_UNSPECIFIED)
    }
  }

  private fun skipIfNeeded(stream: InputStream) {
    if (bytesToSkip <= 0L) return
    val scratch = ByteArray(8192)
    while (bytesToSkip > 0L) {
      val step = minOf(bytesToSkip, scratch.size.toLong()).toInt()
      val read = stream.read(scratch, 0, step)
      if (Thread.currentThread().isInterrupted) {
        throw IOException("Interrupted while skipping stream")
      }
      if (read == -1) {
        throw EOFException("Unexpected EOF while skipping to offset")
      }
      bytesToSkip -= read
    }
  }

  override fun getUri(): Uri? {
    val finalUrl = response?.request?.url?.toString()
    return if (finalUrl != null) Uri.parse(finalUrl) else currentDataSpec?.uri
  }

  override fun getResponseHeaders(): Map<String, List<String>> = responseHeadersMap

  override fun close() {
    currentDataSpec = null
    closeConnectionQuietly()
    if (opened) {
      Log.d("CineBoxHttp", "close id=${System.identityHashCode(this)} delivered=$bytesRead remainingSkip=$bytesToSkip")
      opened = false
      transferEnded()
    }
  }

  private fun closeConnectionQuietly() {
    try {
      responseStream?.close()
    } catch (_: Throwable) {
    }
    responseStream = null
    try {
      response?.close()
    } catch (_: Throwable) {
    }
    response = null
  }

  private fun buildRequest(
    dataSpec: DataSpec,
    forceZeroToEndRange: Boolean,
    stripReferer: Boolean
  ): Request {
    val requestBuilder = Request.Builder().url(dataSpec.uri.toString())
    requestBuilder.header("User-Agent", userAgent)
    for ((k, v) in defaultHeaders) {
      if (stripReferer && k.equals("Referer", ignoreCase = true)) continue
      if (!k.equals("User-Agent", ignoreCase = true) && !k.equals("Range", ignoreCase = true)) {
        requestBuilder.header(k, v)
      }
    }
    for ((k, v) in dataSpec.httpRequestHeaders) {
      if (stripReferer && k.equals("Referer", ignoreCase = true)) continue
      if (!k.equals("Range", ignoreCase = true)) {
        requestBuilder.header(k, v)
      }
    }

    val rangeHeader = buildRangeHeader(dataSpec.position, dataSpec.length, forceZeroToEndRange)
    if (rangeHeader != null) {
      requestBuilder.header("Range", rangeHeader)
    }
    return requestBuilder.build()
  }

  private fun buildRangeHeader(
    position: Long,
    length: Long,
    forceZeroToEndRange: Boolean = false
  ): String? {
    if (position == 0L && length == C.LENGTH_UNSET.toLong() && !forceZeroToEndRange) return null
    val sb = StringBuilder("bytes=").append(position).append("-")
    if (length != C.LENGTH_UNSET.toLong()) {
      sb.append(position + length - 1)
    }
    return sb.toString()
  }
}
