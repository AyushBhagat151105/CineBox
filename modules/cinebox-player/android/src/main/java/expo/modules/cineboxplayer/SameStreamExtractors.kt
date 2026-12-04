package expo.modules.cineboxplayer

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.*

/** Keeps the extractor's index when available. For a finite unindexed movie, Media3
 * can seek in its sample queues or read from the beginning to the requested timestamp. */
@OptIn(UnstableApi::class)
internal class SameStreamExtractors(private val delegate: ExtractorsFactory) : ExtractorsFactory by delegate {
  override fun createExtractors(): Array<Extractor> = wrap(delegate.createExtractors())

  override fun createExtractors(uri: Uri, responseHeaders: Map<String, List<String>>): Array<Extractor> =
    wrap(delegate.createExtractors(uri, responseHeaders))

  private fun wrap(extractors: Array<Extractor>): Array<Extractor> = Array(extractors.size) { i ->
    object : ForwardingExtractor(extractors[i]) {
      override fun init(output: ExtractorOutput) {
        super.init(object : ForwardingExtractorOutput(output) {
          override fun seekMap(map: SeekMap) {
            if (map.isSeekable || map.durationUs <= 0) {
              super.seekMap(map)
            } else {
              super.seekMap(object : SeekMap by map {
                override fun isSeekable() = true
                override fun getSeekPoints(timeUs: Long) = SeekMap.SeekPoints(SeekPoint.START)
              })
            }
          }
        })
      }
    }
  }
}
