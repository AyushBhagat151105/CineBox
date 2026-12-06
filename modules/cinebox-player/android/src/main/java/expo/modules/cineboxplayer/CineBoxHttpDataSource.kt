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
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import java.io.BufferedInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.InterruptedIOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private const val MAX_BLIND_SKIP_BYTES = 262_144L
private const val MAX_TRANSIENT_HTTP_RETRIES = 2
private const val INITIAL_CHUNK_BYTES = 2L * 1024 * 1024
private const val MID_CHUNK_BYTES = 4L * 1024 * 1024
private const val MAX_CHUNK_BYTES = 8L * 1024 * 1024
private const val SOCKET_READ_BLOCK_BYTES = 65_536

/**
 * HTTP/1.1 streaming DataSource with rolling bounded Range chunks and an asynchronous
 * read-ahead ring buffer so Media3 drains CDNs continuously without HTTP/2 window
 * bottlenecks or micro-read stalls.
 */
@OptIn(UnstableApi::class)
class CineBoxHttpDataSource(
  private val client: OkHttpClient,
  private val userAgent: String,
  private val defaultHeaders: Map<String, String>,
  private val allowLinearSkip: Boolean,
  private val lowMemory: Boolean
) : BaseDataSource(/* isNetwork= */ true) {

  class Factory(
    private val userAgent: String,
    private val defaultHeaders: Map<String, String> = emptyMap(),
    private val allowLinearSkip: Boolean = false,
    private val lowMemory: Boolean = false
  ) : DataSource.Factory {
    override fun createDataSource(): DataSource {
      return CineBoxHttpDataSource(streamClient, userAgent, defaultHeaders, allowLinearSkip, lowMemory)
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

      internal val streamClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
          .protocols(listOf(Protocol.HTTP_1_1))
          .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
          .connectTimeout(15, TimeUnit.SECONDS)
          .readTimeout(25, TimeUnit.SECONDS)
          .writeTimeout(15, TimeUnit.SECONDS)
          .followRedirects(true)
          .followSslRedirects(true)
          .retryOnConnectionFailure(true)
          .build()
      }

      internal val prefetchExecutor = Executors.newCachedThreadPool { r ->
        Thread(r, "CineBoxPrefetch").apply { isDaemon = true }
      }
    }
  }

  private var currentDataSpec: DataSpec? = null
  @Volatile private var activeCall: Call? = null
  private var response: Response? = null
  private var directStream: InputStream? = null
  private var ringReader: RingPrefetchReader? = null
  private var opened = false
  private var bytesToSkip = 0L
  private var bytesRemaining = C.LENGTH_UNSET.toLong()
  private var bytesRead = 0L
  private var responseHeadersMap: Map<String, List<String>> = emptyMap()

  private data class OpenResult(
    val response: Response,
    val bodyStream: InputStream,
    val code: Int,
    val contentLength: Long,
    val hasPartialContent: Boolean,
    val totalLength: Long
  )

  private fun parseTotalLength(contentRangeHeader: String?): Long {
    if (contentRangeHeader.isNullOrBlank()) return C.LENGTH_UNSET.toLong()
    val slashIdx = contentRangeHeader.lastIndexOf('/')
    if (slashIdx < 0 || slashIdx + 1 >= contentRangeHeader.length) return C.LENGTH_UNSET.toLong()
    val totalStr = contentRangeHeader.substring(slashIdx + 1).trim()
    if (totalStr == "*") return C.LENGTH_UNSET.toLong()
    return totalStr.toLongOrNull() ?: C.LENGTH_UNSET.toLong()
  }

  private fun openChunkHttp(
    dataSpec: DataSpec,
    rangeStart: Long,
    rangeLength: Long
  ): OpenResult {
    val host = dataSpec.uri.host?.lowercase().orEmpty()
    val isWorkersHost = host.contains("workers.dev")
    val hasReferer =
      defaultHeaders.keys.any { it.equals("Referer", ignoreCase = true) } ||
        dataSpec.httpRequestHeaders.keys.any { it.equals("Referer", ignoreCase = true) }

    var requestLen = rangeLength
    var forceZeroToEndRange =
      isWorkersHost && rangeStart == 0L && requestLen == C.LENGTH_UNSET.toLong()
    var stripReferer = false
    var executed: Response? = null
    var lastCode = 0

    for (attempt in 0..MAX_TRANSIENT_HTTP_RETRIES) {
      val request = buildRequest(dataSpec, rangeStart, requestLen, forceZeroToEndRange, stripReferer)
      val call = client.newCall(request)
      activeCall = call
      val attemptResponse = try {
        call.execute()
      } catch (e: IOException) {
        if (activeCall === call) activeCall = null
        throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
      }

      lastCode = attemptResponse.code
      if (attemptResponse.isSuccessful && attemptResponse.body != null) {
        executed = attemptResponse
        break
      }

      attemptResponse.close()
      if (activeCall === call) activeCall = null

      val boundedReject =
        requestLen != C.LENGTH_UNSET.toLong() &&
          (lastCode == 400 || lastCode == 403 || lastCode == 416 || lastCode == 501)
      val isTransient =
        boundedReject ||
          lastCode == 403 ||
          lastCode == 502 ||
          lastCode == 503 ||
          lastCode == 504 ||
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

      if (boundedReject) {
        requestLen = C.LENGTH_UNSET.toLong()
        if (isWorkersHost && rangeStart == 0L) forceZeroToEndRange = true
      } else if (lastCode == 416 && forceZeroToEndRange) {
        forceZeroToEndRange = false
      } else if (lastCode == 403 && rangeStart == 0L && requestLen == C.LENGTH_UNSET.toLong()) {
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
    val body = validResponse.body
      ?: throw DataSourceException(IOException("Empty response body"), PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)

    val code = validResponse.code
    val contentRangeHeader = validResponse.header("Content-Range")
    val hasPartialContent = code == 206 && !contentRangeHeader.isNullOrBlank()
    val totalLength = if (hasPartialContent) parseTotalLength(contentRangeHeader) else C.LENGTH_UNSET.toLong()

    return OpenResult(
      response = validResponse,
      bodyStream = body.byteStream(),
      code = code,
      contentLength = body.contentLength(),
      hasPartialContent = hasPartialContent,
      totalLength = totalLength
    )
  }

  override fun open(dataSpec: DataSpec): Long {
    this.currentDataSpec = dataSpec
    this.bytesRead = 0L
    this.bytesToSkip = 0L
    transferInitializing(dataSpec)

    val isUnboundedStream = dataSpec.length == C.LENGTH_UNSET.toLong()
    val initialRequestLen = if (isUnboundedStream) INITIAL_CHUNK_BYTES else dataSpec.length
    val first = openChunkHttp(dataSpec, dataSpec.position, initialRequestLen)

    response = first.response
    responseHeadersMap = first.response.headers.toMultimap()

    if (!allowLinearSkip && dataSpec.position > MAX_BLIND_SKIP_BYTES && !first.hasPartialContent) {
      closeConnectionQuietly()
      throw DataSourceException(
        IOException("Server ignored Range request (HTTP ${first.code} at offset ${dataSpec.position})"),
        PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE
      )
    }

    bytesToSkip = if (!first.hasPartialContent && dataSpec.position > 0L) dataSpec.position else 0L

    val resolvedLength = if (dataSpec.length != C.LENGTH_UNSET.toLong()) {
      dataSpec.length
    } else if (first.hasPartialContent && first.totalLength > 0L) {
      (first.totalLength - dataSpec.position).coerceAtLeast(0L)
    } else if (!first.hasPartialContent && first.contentLength >= 0L) {
      (first.contentLength - bytesToSkip).coerceAtLeast(0L)
    } else {
      C.LENGTH_UNSET.toLong()
    }

    bytesRemaining = resolvedLength
    Log.d(
      "CineBoxHttp",
      "open id=${System.identityHashCode(this)} offset=${dataSpec.position} http=${first.code} skip=$bytesToSkip total=${first.totalLength}"
    )

    if (isUnboundedStream) {
      val ringCapacity = if (lowMemory) 4 * 1024 * 1024 else 8 * 1024 * 1024
      val canChunkContinue = first.hasPartialContent
      val reader = RingPrefetchReader(
        dataSpec = dataSpec,
        initialResponse = first.response,
        initialStream = first.bodyStream,
        initialSkipBytes = bytesToSkip,
        canChunkContinue = canChunkContinue,
        chunkStartOffset = dataSpec.position,
        initialRequestedLen = if (canChunkContinue) INITIAL_CHUNK_BYTES else C.LENGTH_UNSET.toLong(),
        totalLength = first.totalLength,
        capacity = ringCapacity
      )
      bytesToSkip = 0L
      ringReader = reader
      Factory.prefetchExecutor.execute(reader)
    } else {
      directStream = BufferedInputStream(first.bodyStream, SOCKET_READ_BLOCK_BYTES)
    }

    opened = true
    transferStarted(dataSpec)
    return bytesRemaining
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (bytesRemaining == 0L) return C.RESULT_END_OF_INPUT

    val reader = ringReader
    if (reader != null) {
      val maxWant = if (bytesRemaining == C.LENGTH_UNSET.toLong()) {
        length
      } else {
        minOf(length.toLong(), bytesRemaining).toInt()
      }
      val read = try {
        reader.read(buffer, offset, maxWant)
      } catch (e: IOException) {
        throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_UNSPECIFIED)
      }
      if (read <= 0) return C.RESULT_END_OF_INPUT
      if (bytesRemaining != C.LENGTH_UNSET.toLong()) {
        bytesRemaining -= read
      }
      bytesRead += read
      bytesTransferred(read)
      return read
    }

    val stream = directStream ?: return C.RESULT_END_OF_INPUT
    return try {
      skipIfNeeded(stream)
      if (bytesRemaining == 0L) return C.RESULT_END_OF_INPUT

      val bytesToRead = if (bytesRemaining == C.LENGTH_UNSET.toLong()) {
        length
      } else {
        minOf(length.toLong(), bytesRemaining).toInt()
      }

      val read = stream.read(buffer, offset, bytesToRead)
      if (read == -1) return C.RESULT_END_OF_INPUT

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
    val scratch = ByteArray(16_384)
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
      Log.d("CineBoxHttp", "close id=${System.identityHashCode(this)} delivered=$bytesRead")
      opened = false
      transferEnded()
    }
  }

  private fun closeConnectionQuietly() {
    ringReader?.close()
    ringReader = null
    try {
      activeCall?.cancel()
    } catch (_: Throwable) {
    }
    activeCall = null
    try {
      directStream?.close()
    } catch (_: Throwable) {
    }
    directStream = null
    try {
      response?.close()
    } catch (_: Throwable) {
    }
    response = null
  }

  private inner class RingPrefetchReader(
    private val dataSpec: DataSpec,
    initialResponse: Response,
    initialStream: InputStream,
    private val initialSkipBytes: Long,
    private var canChunkContinue: Boolean,
    private var chunkStartOffset: Long,
    private var initialRequestedLen: Long,
    private val totalLength: Long,
    private val capacity: Int
  ) : Runnable {

    private val lock = Object()
    private val ring = ByteArray(capacity)
    private var head = 0
    private var tail = 0
    private var available = 0
    private var eof = false
    private var error: IOException? = null
    @Volatile private var closed = false
    @Volatile private var currentResponse: Response? = initialResponse
    @Volatile private var currentStream: InputStream? = initialStream

    override fun run() {
      val readScratch = ByteArray(SOCKET_READ_BLOCK_BYTES)
      var pendingSkip = initialSkipBytes
      var chunkIndex = 0
      var currentChunkBytesRead = 0L
      var currentChunkRequestedLen = initialRequestedLen

      try {
        while (!closed) {
          val stream = currentStream ?: break

          if (pendingSkip > 0L) {
            val step = minOf(pendingSkip, readScratch.size.toLong()).toInt()
            val skipped = stream.read(readScratch, 0, step)
            if (closed) break
            if (skipped == -1) {
              throw EOFException("Unexpected EOF while skipping to offset")
            }
            pendingSkip -= skipped
            currentChunkBytesRead += skipped
            continue
          }

          val read = stream.read(readScratch, 0, readScratch.size)
          if (closed) break

          if (read == -1) {
            closeCurrentChunk()
            val nextOffset = chunkStartOffset + currentChunkBytesRead
            val reachedKnownEnd = totalLength > 0L && nextOffset >= totalLength
            val shortReadEof =
              currentChunkRequestedLen > 0L && currentChunkBytesRead < currentChunkRequestedLen
            if (!canChunkContinue || reachedKnownEnd || shortReadEof || closed) {
              break
            }

            chunkIndex++
            val targetChunkSize = if (chunkIndex == 1) MID_CHUNK_BYTES else MAX_CHUNK_BYTES
            val reqLen = if (totalLength > 0L) {
              minOf(targetChunkSize, totalLength - nextOffset)
            } else {
              targetChunkSize
            }
            if (reqLen <= 0L) break

            val next = try {
              openChunkHttp(dataSpec, nextOffset, reqLen)
            } catch (e: DataSourceException) {
              if (e.reason == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE && totalLength <= 0L) {
                // Unknown total length ended cleanly at HTTP 416.
                break
              }
              throw e
            }
            if (closed) {
              next.bodyStream.close()
              next.response.close()
              break
            }
            currentResponse = next.response
            currentStream = next.bodyStream
            if (!next.hasPartialContent) {
              canChunkContinue = false
              break
            }
            chunkStartOffset = nextOffset
            currentChunkBytesRead = 0L
            currentChunkRequestedLen = reqLen
            continue
          }

          currentChunkBytesRead += read

          var srcPos = 0
          while (srcPos < read && !closed) {
            synchronized(lock) {
              while (available == capacity && !closed) {
                lock.wait(100L)
              }
              if (closed) return@synchronized

              val free = capacity - available
              val toWrite = minOf(read - srcPos, free)
              val firstPart = minOf(toWrite, capacity - tail)
              System.arraycopy(readScratch, srcPos, ring, tail, firstPart)
              val secondPart = toWrite - firstPart
              if (secondPart > 0) {
                System.arraycopy(readScratch, srcPos + firstPart, ring, 0, secondPart)
              }
              tail = (tail + toWrite) % capacity
              available += toWrite
              srcPos += toWrite
              lock.notifyAll()
            }
          }
        }
      } catch (e: IOException) {
        if (!closed) {
          synchronized(lock) {
            error = e
            lock.notifyAll()
          }
        }
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
      } finally {
        closeCurrentChunk()
        synchronized(lock) {
          eof = true
          lock.notifyAll()
        }
      }
    }

    fun read(dst: ByteArray, dstOffset: Int, maxLen: Int): Int {
      synchronized(lock) {
        while (available == 0 && !eof && error == null && !closed) {
          if (Thread.currentThread().isInterrupted) {
            throw InterruptedIOException("Interrupted while waiting for stream buffer")
          }
          lock.wait(100L)
        }
        if (closed) return -1
        if (available > 0) {
          val toRead = minOf(available, maxLen)
          val firstPart = minOf(toRead, capacity - head)
          System.arraycopy(ring, head, dst, dstOffset, firstPart)
          val secondPart = toRead - firstPart
          if (secondPart > 0) {
            System.arraycopy(ring, 0, dst, dstOffset + firstPart, secondPart)
          }
          head = (head + toRead) % capacity
          available -= toRead
          lock.notifyAll()
          return toRead
        }
        error?.let { throw it }
        return -1
      }
    }

    fun close() {
      closed = true
      closeCurrentChunk()
      synchronized(lock) {
        lock.notifyAll()
      }
    }

    private fun closeCurrentChunk() {
      try {
        currentStream?.close()
      } catch (_: Throwable) {
      }
      currentStream = null
      try {
        currentResponse?.close()
      } catch (_: Throwable) {
      }
      currentResponse = null
    }
  }

  private fun buildRequest(
    dataSpec: DataSpec,
    rangeStart: Long,
    rangeLength: Long,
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

    val rangeHeader = buildRangeHeader(rangeStart, rangeLength, forceZeroToEndRange)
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
