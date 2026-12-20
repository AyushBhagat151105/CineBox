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
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import java.io.BufferedInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.InterruptedIOException
import java.net.Inet4Address
import java.net.InetAddress
import java.util.TreeMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private const val MAX_BLIND_SKIP_BYTES = 262_144L
private const val MAX_LINEAR_SKIP_BYTES = 2L * 1024 * 1024
private const val MAX_TRANSIENT_HTTP_RETRIES = 2
private const val MAX_SLOT_SOCKET_RETRIES = 2
private const val INITIAL_CHUNK_BYTES = 1L * 1024 * 1024
private const val PARALLEL_CHUNK_BYTES = 4L * 1024 * 1024
private const val PARALLEL_UNLOCK_BYTES = 262_144L
private const val SOCKET_READ_BLOCK_BYTES = 65_536

/**
 * HTTP/1.1 streaming DataSource with IPv4-prioritized DNS, keep-alive pooling,
 * and multi-worker parallel HTTP Range prefetching so high-bitrate 4K streams
 * stay ahead of playback without 8MB stall gaps or IPv6 handshake timeouts.
 */
@OptIn(UnstableApi::class)
class CineBoxHttpDataSource(
  private val client: OkHttpClient,
  private val userAgent: String,
  private val defaultHeaders: Map<String, String>,
  private val allowLinearSkip: Boolean,
  private val lowMemory: Boolean,
  private val download: ParallelVideoDownload? = null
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
      /** Prioritize IPv4 so networks with blackholed IPv6 avoid 1s+ Happy-Eyeballs timeouts. */
      private val ipv4FirstDns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
          val addresses = Dns.SYSTEM.lookup(hostname)
          val v4 = ArrayList<InetAddress>(addresses.size)
          val rest = ArrayList<InetAddress>(addresses.size)
          for (addr in addresses) {
            if (addr is Inet4Address) v4.add(addr) else rest.add(addr)
          }
          v4.addAll(rest)
          return v4
        }
      }

      internal val sharedClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
          .dns(ipv4FirstDns)
          .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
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
          .dns(ipv4FirstDns)
          .protocols(listOf(Protocol.HTTP_1_1))
          .connectionPool(ConnectionPool(24, 5, TimeUnit.MINUTES))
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
  @Volatile private var ringReader: RingPrefetchReader? = null
  private var opened = false
  private var bytesToSkip = 0L
  private var bytesRemaining = C.LENGTH_UNSET.toLong()
  private var bytesRead = 0L
  private var responseHeadersMap: Map<String, List<String>> = emptyMap()

  private data class OpenResult(
    val call: Call,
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
    rangeLength: Long,
    onCallCreated: ((Call) -> Unit)? = null,
    onCallFinished: ((Call) -> Unit)? = null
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
    var executedCall: Call? = null
    var lastCode = 0

    for (attempt in 0..MAX_TRANSIENT_HTTP_RETRIES) {
      val request = buildRequest(dataSpec, rangeStart, requestLen, forceZeroToEndRange, stripReferer)
      val call = client.newCall(request)
      onCallCreated?.invoke(call)
      if (onCallCreated == null) activeCall = call

      val attemptResponse = try {
        call.execute()
      } catch (e: IOException) {
        onCallFinished?.invoke(call)
        if (activeCall === call) activeCall = null
        throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
      }

      lastCode = attemptResponse.code
      if (attemptResponse.isSuccessful && attemptResponse.body != null) {
        executed = attemptResponse
        executedCall = call
        break
      }

      attemptResponse.close()
      onCallFinished?.invoke(call)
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
    val validCall = executedCall
      ?: throw DataSourceException(IOException("HTTP status $lastCode"), PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)
    val body = validResponse.body
      ?: throw DataSourceException(IOException("Empty response body"), PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)

    if (download != null && !download.accepts(validResponse, rangeStart, rangeLength)) {
      validResponse.close()
      onCallFinished?.invoke(validCall)
      throw DataSourceException(IOException("Unsafe download range"), PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)
    }
    val code = validResponse.code
    val contentRangeHeader = validResponse.header("Content-Range")
    val hasPartialContent = code == 206
    if (hasPartialContent && contentRangeHeader?.startsWith("bytes $rangeStart-", ignoreCase = true) != true) {
      validResponse.close()
      onCallFinished?.invoke(validCall)
      if (activeCall === validCall) activeCall = null
      throw DataSourceException(
        IOException("Unexpected Content-Range at offset $rangeStart"),
        PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE
      )
    }
    val totalLength = if (hasPartialContent) parseTotalLength(contentRangeHeader) else C.LENGTH_UNSET.toLong()

    return OpenResult(
      call = validCall,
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

    val maxSkipBytes = if (allowLinearSkip) MAX_LINEAR_SKIP_BYTES else MAX_BLIND_SKIP_BYTES
    if (dataSpec.position > maxSkipBytes && !first.hasPartialContent) {
      closeConnectionQuietly()
      throw DataSourceException(
        IOException("Server ignored Range request (HTTP ${first.code} at offset ${dataSpec.position}, maxSkip=$maxSkipBytes)"),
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

    val canParallelRange =
      isUnboundedStream &&
        first.hasPartialContent &&
        first.contentLength in 1L..INITIAL_CHUNK_BYTES

    if (canParallelRange) {
      val reader = RingPrefetchReader(
        dataSpec = dataSpec,
        firstResult = first,
        initialSkipBytes = bytesToSkip,
        chunkStartOffset = dataSpec.position,
        totalLength = first.totalLength,
        maxWorkers = if (lowMemory) 2 else 3,
        maxBufferedSlots = if (lowMemory) 4 else 6
      )
      bytesToSkip = 0L
      ringReader = reader
      reader.start()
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
      } catch (e: DataSourceException) {
        throw e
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

  internal fun cancelReads() {
    activeCall?.cancel()
    ringReader?.close()
  }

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

  /**
   * Ordered multi-slot Range prefetcher.
   * Slot 0 begins delivering immediately as initial 64KB blocks arrive; once Media3 reads
   * past [PARALLEL_UNLOCK_BYTES] (skipping short EBML/Cues probes), up to [maxWorkers]
   * concurrent HTTP/1.1 Range connections fill ahead slots in parallel.
   */
  private inner class RingPrefetchReader(
    private val dataSpec: DataSpec,
    private val firstResult: OpenResult,
    private val initialSkipBytes: Long,
    chunkStartOffset: Long,
    private val totalLength: Long,
    private val maxWorkers: Int,
    private val maxBufferedSlots: Int
  ) {

    private inner class ChunkSlot(val seq: Int, val expectedSize: Int) {
      var data: ByteArray = ByteArray(expectedSize.coerceAtLeast(1))
      var written: Int = 0
      var completed: Boolean = false
      var isFinalEof: Boolean = false
      var error: IOException? = null
    }

    private val lock = Object()
    private val slots = TreeMap<Int, ChunkSlot>()
    private val inFlightCalls = HashSet<Call>()
    private val openStreams = HashSet<Response>()

    private var headSeq = 0
    private var headPos = 0
    private var totalDeliveredToPlayer = 0L
    private var nextScheduledSeq = 1
    private var nextScheduledOffset = chunkStartOffset + firstResult.contentLength.coerceAtLeast(0L)
    private var activeWorkers = 0
    private var noMoreChunks = false
    @Volatile private var closed = false

    fun start() {
      val slot0Size = firstResult.contentLength.toInt().coerceAtLeast(SOCKET_READ_BLOCK_BYTES)
      val slot0 = ChunkSlot(seq = 0, expectedSize = slot0Size)
      synchronized(lock) {
        slots[0] = slot0
        inFlightCalls.add(firstResult.call)
        openStreams.add(firstResult.response)
        activeWorkers++
      }
      Factory.prefetchExecutor.execute {
        runSlot0(slot0)
      }
    }

    private fun runSlot0(slot: ChunkSlot) {
      val readScratch = ByteArray(SOCKET_READ_BLOCK_BYTES)
      var pendingSkip = initialSkipBytes
      try {
        val stream = firstResult.bodyStream
        while (!closed) {
          if (pendingSkip > 0L) {
            val step = minOf(pendingSkip, readScratch.size.toLong()).toInt()
            val skipped = stream.read(readScratch, 0, step)
            if (closed || skipped == -1) break
            pendingSkip -= skipped
            continue
          }
          val read = stream.read(readScratch, 0, readScratch.size)
          if (closed) break
          if (read == -1) break
          appendToSlot(slot, readScratch, read)
        }
        synchronized(lock) {
          slot.completed = true
          if ((totalLength > 0L && nextScheduledOffset >= totalLength) ||
            firstResult.contentLength < INITIAL_CHUNK_BYTES
          ) {
            slot.isFinalEof = true
            noMoreChunks = true
          }
          lock.notifyAll()
        }
      } catch (e: IOException) {
        markSlotError(slot, e)
      } finally {
        cleanupOpenResource(firstResult.call, firstResult.response, firstResult.bodyStream)
        onWorkerFinished()
      }
    }

    private fun maybeDispatchWorkersLocked() {
      if (closed || noMoreChunks) return
      val unlocked = totalDeliveredToPlayer >= PARALLEL_UNLOCK_BYTES
      val targetWorkers = if (unlocked) maxWorkers else 1

      while (!closed && !noMoreChunks && activeWorkers < targetWorkers) {
        if (nextScheduledSeq - headSeq >= maxBufferedSlots) break
        if (totalLength > 0L && nextScheduledOffset >= totalLength) {
          noMoreChunks = true
          break
        }

        val seq = nextScheduledSeq++
        val reqOffset = nextScheduledOffset
        val reqLen = if (totalLength > 0L) {
          minOf(PARALLEL_CHUNK_BYTES, totalLength - reqOffset)
        } else {
          PARALLEL_CHUNK_BYTES
        }
        if (reqLen <= 0L) {
          noMoreChunks = true
          break
        }
        nextScheduledOffset += reqLen

        val slot = ChunkSlot(seq = seq, expectedSize = reqLen.toInt())
        slots[seq] = slot
        activeWorkers++

        Factory.prefetchExecutor.execute {
          runRangeSlot(slot, reqOffset, reqLen)
        }
      }
    }

    private fun isTransientSlotIoError(e: IOException): Boolean {
      if (e is DataSourceException) {
        return e.reason == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED &&
          e.cause is IOException
      }
      return true
    }

    private fun runRangeSlot(slot: ChunkSlot, offset: Long, reqLen: Long) {
      val readScratch = ByteArray(SOCKET_READ_BLOCK_BYTES)
      var totalRead = 0L
      var rejectedNonPartial = false

      try {
        for (attempt in 0..MAX_SLOT_SOCKET_RETRIES) {
          if (closed) return
          var res: OpenResult? = null
          try {
            val currentOffset = offset + totalRead
            val currentLen = reqLen - totalRead
            if (currentLen <= 0L) break

            res = openChunkHttp(
              dataSpec = dataSpec,
              rangeStart = currentOffset,
              rangeLength = currentLen,
              onCallCreated = { call ->
                synchronized(lock) {
                  if (closed) {
                    call.cancel()
                  } else {
                    inFlightCalls.add(call)
                  }
                }
              },
              onCallFinished = { call ->
                synchronized(lock) { inFlightCalls.remove(call) }
              }
            )

            if (closed) return

            if (slot.seq > 0 && !res.hasPartialContent) {
              rejectedNonPartial = true
              try {
                res.call.cancel()
              } catch (_: Throwable) {
              }
              throw DataSourceException(
                IOException("Server returned HTTP ${res.code} instead of 206 Partial Content for slot=${slot.seq} offset=$currentOffset"),
                PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE
              )
            }

            synchronized(lock) {
              if (closed) return
              openStreams.add(res.response)
            }

            val stream = res.bodyStream
            var hitEof = false
            while (!closed && totalRead < reqLen) {
              val toRead = minOf(readScratch.size.toLong(), reqLen - totalRead).toInt()
              val read = stream.read(readScratch, 0, toRead)
              if (closed) return
              if (read == -1) {
                hitEof = true
                break
              }
              totalRead += read
              appendToSlot(slot, readScratch, read)
            }

            if (!hitEof && totalRead >= reqLen && res.contentLength > currentLen) {
              try {
                res.call.cancel()
              } catch (_: Throwable) {
              }
            }

            synchronized(lock) {
              slot.completed = true
              if (hitEof || !res.hasPartialContent || totalRead < reqLen || (totalLength > 0L && offset + totalRead >= totalLength)) {
                slot.isFinalEof = true
                noMoreChunks = true
              }
              lock.notifyAll()
            }
            return
          } catch (e: IOException) {
            val canRetry =
              attempt < MAX_SLOT_SOCKET_RETRIES &&
                !closed &&
                !Thread.currentThread().isInterrupted &&
                isTransientSlotIoError(e)
            if (!canRetry) throw e

            val delayMs = 150L * (attempt + 1)
            Log.w(
              "CineBoxHttp",
              "Retrying slot=${slot.seq} offset=${offset + totalRead} attempt=${attempt + 1}: ${e.message}"
            )
            res?.let {
              try {
                it.call.cancel()
              } catch (_: Throwable) {
              }
              cleanupOpenResource(it.call, it.response, it.bodyStream)
              res = null
            }
            try {
              synchronized(lock) {
                if (!closed) lock.wait(delayMs)
              }
            } catch (ie: InterruptedException) {
              Thread.currentThread().interrupt()
              throw DataSourceException(ie, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
            }
          } finally {
            res?.let { cleanupOpenResource(it.call, it.response, it.bodyStream) }
          }
        }
      } catch (e: DataSourceException) {
        if (!rejectedNonPartial &&
          e.reason == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE &&
          totalLength <= 0L
        ) {
          synchronized(lock) {
            slot.completed = true
            slot.isFinalEof = true
            noMoreChunks = true
            lock.notifyAll()
          }
        } else {
          markSlotError(slot, e)
        }
      } catch (e: IOException) {
        markSlotError(slot, e)
      } finally {
        onWorkerFinished()
      }
    }

    private fun appendToSlot(slot: ChunkSlot, src: ByteArray, count: Int) {
      synchronized(lock) {
        if (closed) return
        val needed = slot.written + count
        if (needed > slot.data.size) {
          val newCap = maxOf(needed, slot.data.size + (slot.data.size ushr 1).coerceAtLeast(count))
          slot.data = slot.data.copyOf(newCap)
        }
        System.arraycopy(src, 0, slot.data, slot.written, count)
        slot.written = needed
        download?.received(count)
        lock.notifyAll()
      }
    }

    private fun markSlotError(slot: ChunkSlot, e: IOException) {
      synchronized(lock) {
        if (!closed) {
          slot.error = e
          slot.completed = true
          lock.notifyAll()
        }
      }
    }

    private fun cleanupOpenResource(call: Call, resp: Response, stream: InputStream) {
      synchronized(lock) {
        inFlightCalls.remove(call)
        openStreams.remove(resp)
      }
      try {
        stream.close()
      } catch (_: Throwable) {
      }
      try {
        resp.close()
      } catch (_: Throwable) {
      }
    }

    private fun onWorkerFinished() {
      synchronized(lock) {
        activeWorkers = (activeWorkers - 1).coerceAtLeast(0)
        maybeDispatchWorkersLocked()
        lock.notifyAll()
      }
    }

    fun read(dst: ByteArray, dstOffset: Int, maxLen: Int): Int {
      synchronized(lock) {
        while (!closed) {
          val current = slots[headSeq]
          if (current != null) {
            val available = current.written - headPos
            if (available > 0) {
              val toRead = minOf(available, maxLen)
              System.arraycopy(current.data, headPos, dst, dstOffset, toRead)
              headPos += toRead
              totalDeliveredToPlayer += toRead

              if (headPos >= current.written && current.completed && current.error == null) {
                slots.remove(headSeq)
                headSeq++
                headPos = 0
                if (current.isFinalEof && slots.isEmpty()) {
                  noMoreChunks = true
                }
              }

              maybeDispatchWorkersLocked()
              lock.notifyAll()
              return toRead
            }

            if (current.completed) {
              current.error?.let { throw it }
              if (current.isFinalEof) return -1
              slots.remove(headSeq)
              headSeq++
              headPos = 0
              maybeDispatchWorkersLocked()
              continue
            }
          } else {
            if (noMoreChunks) return -1
            maybeDispatchWorkersLocked()
          }

          if (Thread.currentThread().isInterrupted) {
            throw InterruptedIOException("Interrupted while waiting for stream buffer")
          }
          lock.wait(100L)
        }
        return -1
      }
    }

    fun close() {
      val callsToCancel: List<Call>
      val responsesToClose: List<Response>
      synchronized(lock) {
        closed = true
        callsToCancel = inFlightCalls.toList()
        responsesToClose = openStreams.toList()
        inFlightCalls.clear()
        openStreams.clear()
        slots.clear()
        lock.notifyAll()
      }
      for (c in callsToCancel) {
        try {
          c.cancel()
        } catch (_: Throwable) {
        }
      }
      for (r in responsesToClose) {
        try {
          r.close()
        } catch (_: Throwable) {
        }
      }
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
