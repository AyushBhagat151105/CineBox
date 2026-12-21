package expo.modules.cineboxplayer

import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.ForwardingExtractor
import androidx.media3.extractor.ForwardingExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.SeekPoint
import java.io.EOFException

private const val MAX_CLUSTER_RESYNC_BYTES = 10 * 1024 * 1024
private const val RESYNC_SCAN_STEP_BYTES = 16_384

/**
 * Provides proportional HTTP-206 byte seeking + EBML Cluster resynchronization when an MKV/container
 * stream lacks an internal Cues index, instead of collapsing seeks back to byte 0 / 00:00.
 */
@OptIn(UnstableApi::class)
internal class SameStreamExtractors(
  private val delegate: ExtractorsFactory
) : ExtractorsFactory by delegate {

  override fun createExtractors(): Array<Extractor> = wrap(delegate.createExtractors())

  override fun createExtractors(
    uri: Uri,
    responseHeaders: Map<String, List<String>>
  ): Array<Extractor> = wrap(delegate.createExtractors(uri, responseHeaders))

  private fun wrap(extractors: Array<Extractor>): Array<Extractor> = Array(extractors.size) { i ->
    val inner = extractors[i]
    val isMatroska = inner.javaClass.name.contains("Matroska", ignoreCase = true)

    object : ForwardingExtractor(inner) {
      private var streamLengthBytes: Long = C.LENGTH_UNSET.toLong()
      private var lastInputPosition: Long = 0L
      private var headerEndOffset: Long = 4096L
      private var hasResolvedSeekMap = false
      private var usesEstimatedSeek = false
      private var needsClusterResync = false

      override fun init(output: ExtractorOutput) {
        super.init(object : ForwardingExtractorOutput(output) {
          override fun seekMap(map: SeekMap) {
            hasResolvedSeekMap = true
            headerEndOffset = lastInputPosition.coerceIn(0L, 2 * 1024 * 1024L)
            val totalLen = streamLengthBytes

            if (map.isSeekable || map.durationUs <= 0L || totalLen <= 65_536L) {
              usesEstimatedSeek = false
              super.seekMap(map)
              return
            }

            usesEstimatedSeek = true
            val durationUs = map.durationUs
            val dataStart = headerEndOffset.coerceAtMost(totalLen / 4)
            val maxSeekPos = (totalLen - 16_384L).coerceAtLeast(dataStart)
            Log.i(
              "CineBoxPlayer",
              "Using proportional byte SeekMap for unindexed stream durationUs=$durationUs totalBytes=$totalLen start=$dataStart"
            )

            super.seekMap(object : SeekMap {
              override fun isSeekable(): Boolean = true

              override fun getDurationUs(): Long = durationUs

              override fun getSeekPoints(timeUs: Long): SeekMap.SeekPoints {
                val clampedUs = timeUs.coerceIn(0L, durationUs)
                if (clampedUs <= 0L) {
                  return SeekMap.SeekPoints(SeekPoint(0L, dataStart))
                }
                val payloadSpan = (totalLen - dataStart).coerceAtLeast(1L)
                val fraction = clampedUs.toDouble() / durationUs.toDouble()
                val estimatedPos = dataStart + (payloadSpan.toDouble() * fraction).toLong()
                val clampedPos = estimatedPos.coerceIn(dataStart, maxSeekPos)
                return SeekMap.SeekPoints(SeekPoint(clampedUs, clampedPos))
              }
            })
          }
        })
      }

      override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
        if (input.length > 0L) {
          streamLengthBytes = input.length
        }
        lastInputPosition = input.position

        if (needsClusterResync) {
          needsClusterResync = false
          if (isMatroska && usesEstimatedSeek) {
            resyncToNextCluster(input)
          }
        }

        val res = super.read(input, seekPosition)
        lastInputPosition = input.position
        return res
      }

      override fun seek(position: Long, timeUs: Long) {
        needsClusterResync = isMatroska && usesEstimatedSeek && position > headerEndOffset
        super.seek(position, timeUs)
      }
    }
  }

  /**
   * Advances [input] forward to the next valid Matroska Cluster EBML element (`1F 43 B6 75`)
   * so mid-stream byte seeks decode cleanly without EBML misalignment errors.
   */
  private fun resyncToNextCluster(input: ExtractorInput) {
    val window = ByteArray(RESYNC_SCAN_STEP_BYTES)
    var scanned = 0L

    try {
      while (scanned < MAX_CLUSTER_RESYNC_BYTES) {
        input.resetPeekPosition()
        val peeked = peekUpTo(input, window, window.size)
        if (peeked < 10) return

        val limit = peeked - 10
        for (i in 0..limit) {
          if (
            window[i] == 0x1F.toByte() &&
              window[i + 1] == 0x43.toByte() &&
              window[i + 2] == 0xB6.toByte() &&
              window[i + 3] == 0x75.toByte() &&
              isPlausibleClusterHeader(window, i + 4, peeked)
          ) {
            input.resetPeekPosition()
            if (i > 0) {
              input.skipFully(i)
            }
            return
          }
        }

        val advance = peeked - 10
        if (advance <= 0) return
        input.resetPeekPosition()
        input.skipFully(advance)
        scanned += advance
      }
    } catch (_: EOFException) {
      input.resetPeekPosition()
    }
  }

  private fun peekUpTo(input: ExtractorInput, dst: ByteArray, target: Int): Int {
    val len = input.length
    val maxPossible = if (len > 0L) {
      minOf(target.toLong(), (len - input.position).coerceAtLeast(0L)).toInt()
    } else {
      target
    }
    if (maxPossible <= 0) return 0
    val ok = input.peekFully(dst, 0, maxPossible, /* allowEndOfInput= */ true)
    return if (ok) maxPossible else 0
  }

  private fun isPlausibleClusterHeader(buf: ByteArray, sizeStart: Int, limit: Int): Boolean {
    if (sizeStart >= limit) return false
    val first = buf[sizeStart].toInt() and 0xFF
    if (first == 0) return false
    var mask = 0x80
    var vintLen = 1
    while (vintLen <= 8 && (first and mask) == 0) {
      mask = mask ushr 1
      vintLen++
    }
    if (vintLen > 8 || sizeStart + vintLen >= limit) return false
    val childTag = buf[sizeStart + vintLen].toInt() and 0xFF
    // Valid first child element inside a Matroska Cluster: Timecode(0xE7), Position(0xA7), PrevSize(0xAB),
    // SimpleBlock(0xA3), BlockGroup(0xA0), SilentTracks(0x58), Void(0xEC), CRC-32(0xBF).
    return childTag == 0xE7 ||
      childTag == 0xA7 ||
      childTag == 0xAB ||
      childTag == 0xA3 ||
      childTag == 0xA0 ||
      childTag == 0x58 ||
      childTag == 0xEC ||
      childTag == 0xBF
  }
}
