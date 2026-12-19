package expo.modules.cineboxplayer

import android.app.ActivityManager
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.SurfaceView
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.Locale

private const val TAG = "CineBoxPlayer"
private const val DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

private data class ExternalSubtitleSpec(
  val url: String,
  val mimeType: String,
  val language: String?,
  val label: String?,
  val selectOnLoad: Boolean = false
)

@OptIn(UnstableApi::class)
class CineBoxPlayerView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {

  override val shouldUseAndroidLayout: Boolean = true

  private val onProgress by EventDispatcher()
  private val onPlaybackStateChanged by EventDispatcher()
  private val onTracksChanged by EventDispatcher()
  private val onVideoSizeChanged by EventDispatcher()
  private val onError by EventDispatcher()

  private val rootContainer = FrameLayout(context)
  private val aspectRatioFrameLayout = AspectRatioFrameLayout(context)
  private val surfaceView = SurfaceView(context)
  private val subtitleView = SubtitleView(context)

  private val mainHandler = Handler(Looper.getMainLooper())
  private var exoPlayer: ExoPlayer? = null

  private var currentUrl: String? = null
  private var currentHeaders: Map<String, String> = emptyMap()
  private var currentSubtitles: MutableList<ExternalSubtitleSpec> = mutableListOf()
  private var preferredLanguage: String? = null
  private var didRetryWithoutCues: Boolean = false
  private var hasAppliedPreferredAudio: Boolean = false
  private var pendingSelectLastExternalSub: Boolean = false
  private var lastStatus: String = "idle"
  private var lastTracksSignature: String = ""

  private inline fun runOnMain(crossinline block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      block()
    } else {
      mainHandler.post { block() }
    }
  }

  private val progressRunnable = object : Runnable {
    override fun run() {
      val player = exoPlayer ?: return
      if (player.isPlaying) {
        emitProgress(player)
        mainHandler.postDelayed(this, 200L)
      }
    }
  }

  private val playerListener = object : Player.Listener {
    override fun onPlaybackStateChanged(playbackState: Int) {
      val player = exoPlayer ?: return
      val status = when (playbackState) {
        Player.STATE_IDLE -> "idle"
        Player.STATE_BUFFERING -> "buffering"
        Player.STATE_READY -> "ready"
        Player.STATE_ENDED -> "ended"
        else -> "idle"
      }
      Log.i(TAG, "state=$status positionMs=${player.currentPosition} aheadMs=${player.totalBufferedDuration}")
      lastStatus = status
      emitPlaybackState(player, status)

      if (player.isPlaying) {
        startProgressLoop()
      } else {
        stopProgressLoop()
        emitProgress(player)
      }
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      val player = exoPlayer ?: return
      CineBoxPipBridge.isPlaying = isPlaying
      CineBoxPipBridge.onUpdatePipActions?.invoke()
      emitPlaybackState(player, lastStatus)
      if (isPlaying) {
        startProgressLoop()
      } else {
        stopProgressLoop()
        emitProgress(player)
      }
    }

    override fun onVideoSizeChanged(videoSize: VideoSize) {
      if (videoSize.width > 0 && videoSize.height > 0) {
        val ratio =
          (videoSize.width.toFloat() * videoSize.pixelWidthHeightRatio) / videoSize.height.toFloat()
        aspectRatioFrameLayout.setAspectRatio(ratio)
        post { requestLayout() }
        CineBoxPipBridge.videoWidth = videoSize.width
        CineBoxPipBridge.videoHeight = videoSize.height
        onVideoSizeChanged(
          mapOf(
            "width" to videoSize.width,
            "height" to videoSize.height
          )
        )
      }
    }

    override fun onCues(cueGroup: CueGroup) {
      subtitleView.setCues(cueGroup.cues)
    }

    override fun onTracksChanged(tracks: Tracks) {
      val player = exoPlayer ?: return
      if (!hasAppliedPreferredAudio) {
        hasAppliedPreferredAudio = true
        applyPreferredAudioIfMatched(player, tracks)
      }
      if (pendingSelectLastExternalSub) {
        pendingSelectLastExternalSub = false
        selectLastSubtitleTrack(player, tracks)
      }
      emitTracks(tracks)
    }

    override fun onPlayerError(error: PlaybackException) {
      stopProgressLoop()
      CineBoxPipBridge.isPlaying = false
      lastStatus = "error"

      val code = error.errorCode
      val rootCauseMsg = generateSequence<Throwable>(error.cause) { it.cause }
        .mapNotNull { it.message?.takeIf { m -> m.isNotBlank() } }
        .lastOrNull()
      Log.e(
        TAG,
        "onPlayerError code=${error.errorCodeName} msg=${error.message} cause=$rootCauseMsg url=${currentUrl?.take(80)}",
        error
      )

      // Auto-recover once when large MKV Cues seek fails or upstream ignores Range headers
      val activeUrl = currentUrl
      val canRetryWithoutCues =
        !didRetryWithoutCues &&
          activeUrl != null &&
          (code == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE ||
            code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED ||
            code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED)

      val player = exoPlayer
      if (canRetryWithoutCues && activeUrl != null && player != null) {
        Log.w(TAG, "Retrying stream without MKV Cues seek: ${activeUrl.take(80)}")
        didRetryWithoutCues = true
        val retryFactory = buildMediaSourceFactory(currentHeaders, disableCueSeek = true)
        val retryItem = buildMediaItem(activeUrl, currentSubtitles)
        val positionMs = player.currentPosition.coerceAtLeast(0L)
        val playWhenReady = player.playWhenReady
        player.setMediaSource(retryFactory.createMediaSource(retryItem), positionMs)
        player.prepare()
        player.playWhenReady = playWhenReady
        return
      }

      val isCodecError = code == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ||
        code == PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED ||
        code == PlaybackException.ERROR_CODE_DECODING_FAILED ||
        code == PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES ||
        code == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED ||
        code == PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED ||
        code == PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED

      val isNetworkError = code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
        code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT ||
        code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS ||
        code == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND ||
        code == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE ||
        code == PlaybackException.ERROR_CODE_IO_UNSPECIFIED

      val baseMessage = error.localizedMessage ?: error.message ?: "Playback failed"
      val fullMessage = if (rootCauseMsg != null && !baseMessage.contains(rootCauseMsg)) {
        "$baseMessage ($rootCauseMsg)"
      } else {
        baseMessage
      }

      onError(
        mapOf(
          "code" to error.errorCodeName,
          "errorCode" to code,
          "message" to fullMessage,
          "isCodecError" to isCodecError,
          "isNetworkError" to isNetworkError
        )
      )
    }
  }

  init {
    setBackgroundColor(Color.BLACK)
    orientation = VERTICAL
    gravity = Gravity.CENTER

    aspectRatioFrameLayout.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
    aspectRatioFrameLayout.addView(
      surfaceView,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )

    subtitleView.setApplyEmbeddedStyles(true)
    subtitleView.setApplyEmbeddedFontSizes(true)
    subtitleView.setStyle(
      CaptionStyleCompat(
        Color.WHITE,
        Color.argb(110, 0, 0, 0),
        Color.TRANSPARENT,
        CaptionStyleCompat.EDGE_TYPE_OUTLINE,
        Color.BLACK,
        null
      )
    )

    rootContainer.addView(
      aspectRatioFrameLayout,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
        Gravity.CENTER
      )
    )
    rootContainer.addView(
      subtitleView,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )

    addView(
      rootContainer,
      LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )

    initPlayer()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w > 0 && h > 0) {
      post { measureAndLayout() }
    }
  }

  private fun isLowMemoryDevice(): Boolean {
    val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
    return am?.isLowRamDevice == true || (am?.memoryClass ?: 256) <= 128
  }

  private fun initPlayer() {
    if (exoPlayer != null) return

    val renderersFactory = DefaultRenderersFactory(context).apply {
      // Enable Jellyfin FFmpeg audio decoders (DTS, DTS-HD, TrueHD, AC-3, E-AC-3, FLAC, Opus)
      // while keeping hardware MediaCodec video decoding primary.
      setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
      setEnableDecoderFallback(true)
    }

    val lowMem = isLowMemoryDevice()
    val loadControl = DefaultLoadControl.Builder()
      .setBufferDurationsMs(
        if (lowMem) 15_000 else 25_000,
        if (lowMem) 35_000 else 55_000,
        if (lowMem) 1_500 else 2_000,
        if (lowMem) 3_500 else 4_000
      )
      .setTargetBufferBytes(if (lowMem) 96 * 1024 * 1024 else 160 * 1024 * 1024)
      .setPrioritizeTimeOverSizeThresholds(true)
      // Keep a 10-second rewind inside the buffer despite seek dispatch and keyframe alignment.
      .setBackBuffer(if (lowMem) 12_000 else 15_000, true)
      .build()

    val audioAttributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
      .build()

    val player = ExoPlayer.Builder(context, renderersFactory)
      .setLoadControl(loadControl)
      .setAudioAttributes(audioAttributes, true)
      .setHandleAudioBecomingNoisy(true)
      .build()

    player.setSeekParameters(SeekParameters.CLOSEST_SYNC)
    player.setVideoSurfaceView(surfaceView)
    player.addListener(playerListener)
    exoPlayer = player
  }

  private fun startProgressLoop() {
    mainHandler.removeCallbacks(progressRunnable)
    mainHandler.post(progressRunnable)
  }

  private fun stopProgressLoop() {
    mainHandler.removeCallbacks(progressRunnable)
  }

  private fun emitProgress(player: Player) {
    val duration = player.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: 0L
    val position = player.currentPosition.coerceAtLeast(0L)
    val buffered = player.bufferedPosition.coerceAtLeast(0L)
    onProgress(
      mapOf(
        "positionMs" to position.toDouble(),
        "durationMs" to duration.toDouble(),
        "bufferedMs" to buffered.toDouble(),
        "isPlaying" to player.isPlaying,
        "isSeekable" to player.isCurrentMediaItemSeekable
      )
    )
  }

  private fun emitPlaybackState(player: Player, status: String) {
    val duration = player.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: 0L
    val position = player.currentPosition.coerceAtLeast(0L)
    val buffered = player.bufferedPosition.coerceAtLeast(0L)
    onPlaybackStateChanged(
      mapOf(
        "status" to status,
        "isPlaying" to player.isPlaying,
        "isSeekable" to player.isCurrentMediaItemSeekable,
        "positionMs" to position.toDouble(),
        "durationMs" to duration.toDouble(),
        "bufferedMs" to buffered.toDouble()
      )
    )
  }

  private fun buildLanguageVariants(pref: String): List<String> {
    return when (pref.trim().lowercase(Locale.ROOT)) {
      "hindi" -> listOf("hi", "hin", "hindi")
      "english" -> listOf("en", "eng", "english")
      "tamil" -> listOf("ta", "tam", "tamil")
      "telugu" -> listOf("te", "tel", "telugu")
      "malayalam" -> listOf("ml", "mal", "malayalam")
      "kannada" -> listOf("kn", "kan", "kannada")
      "bengali" -> listOf("bn", "ben", "bengali")
      "japanese" -> listOf("ja", "jpn", "japanese")
      "korean" -> listOf("ko", "kor", "korean")
      else -> listOf(pref.trim().lowercase(Locale.ROOT))
    }
  }

  private fun applyPreferredAudioIfMatched(player: ExoPlayer, tracks: Tracks) {
    val pref = preferredLanguage?.takeIf { it.isNotBlank() } ?: return
    val variants = buildLanguageVariants(pref)

    for (group in tracks.groups) {
      if (group.type != C.TRACK_TYPE_AUDIO) continue
      for (i in 0 until group.length) {
        if (!group.isTrackSupported(i)) continue
        val format = group.getTrackFormat(i)
        val lang = format.language?.lowercase(Locale.ROOT) ?: ""
        val label = format.label?.lowercase(Locale.ROOT) ?: ""
        val matches = variants.any { v ->
          lang == v || lang.startsWith("$v-") || label.contains(v)
        }
        if (matches) {
          if (!group.isTrackSelected(i)) {
            val override = TrackSelectionOverride(group.mediaTrackGroup, listOf(i))
            player.trackSelectionParameters = player.trackSelectionParameters
              .buildUpon()
              .setOverrideForType(override)
              .build()
          }
          return
        }
      }
    }
  }

  private fun selectLastSubtitleTrack(player: ExoPlayer, tracks: Tracks) {
    var targetGroup: Tracks.Group? = null
    var targetIndex = -1
    for (group in tracks.groups) {
      if (group.type != C.TRACK_TYPE_TEXT) continue
      for (i in 0 until group.length) {
        if (group.isTrackSupported(i)) {
          targetGroup = group
          targetIndex = i
        }
      }
    }
    if (targetGroup != null && targetIndex >= 0) {
      val override = TrackSelectionOverride(targetGroup.mediaTrackGroup, listOf(targetIndex))
      player.trackSelectionParameters = player.trackSelectionParameters
        .buildUpon()
        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
        .setOverrideForType(override)
        .build()
    }
  }

  private fun formatDisplayLanguage(format: Format, fallbackIndex: Int, prefix: String): String {
    val rawLabel = format.label?.takeIf { it.isNotBlank() }
    val langCode = format.language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }
    val langName = langCode?.let {
      Locale.forLanguageTag(it).getDisplayLanguage(Locale.ENGLISH).takeIf { d -> d.isNotBlank() } ?: it.uppercase(Locale.ROOT)
    }

    return when {
      rawLabel != null && langName != null && !rawLabel.contains(langName, ignoreCase = true) ->
        "$langName · $rawLabel"
      rawLabel != null -> rawLabel
      langName != null -> langName
      else -> "$prefix ${fallbackIndex + 1}"
    }
  }

  private fun emitTracks(tracks: Tracks) {
    val audioList = mutableListOf<Map<String, Any>>()
    val subtitleList = mutableListOf<Map<String, Any>>()
    val sigBuilder = StringBuilder()

    var audioIdx = 0
    var subIdx = 0

    for ((groupIndex, group) in tracks.groups.withIndex()) {
      when (group.type) {
        C.TRACK_TYPE_AUDIO -> {
          for (trackIndex in 0 until group.length) {
            val fmt = group.getTrackFormat(trackIndex)
            val selected = group.isTrackSelected(trackIndex)
            val supported = group.isTrackSupported(trackIndex)
            val label = formatDisplayLanguage(fmt, audioIdx, "Audio Track")
            val ch = fmt.channelCount.takeIf { it > 0 } ?: 2
            val codec = fmt.sampleMimeType?.substringAfter("/")?.uppercase(Locale.ROOT)
              ?: fmt.codecs?.uppercase(Locale.ROOT) ?: ""

            sigBuilder.append("A:$groupIndex:$trackIndex:$selected;")
            audioList.add(
              mapOf(
                "id" to "$groupIndex:$trackIndex",
                "groupIndex" to groupIndex,
                "trackIndex" to trackIndex,
                "language" to (fmt.language ?: ""),
                "label" to label,
                "channels" to ch,
                "codec" to codec,
                "bitrate" to fmt.bitrate,
                "supported" to supported,
                "isSelected" to selected
              )
            )
            audioIdx++
          }
        }

        C.TRACK_TYPE_TEXT -> {
          for (trackIndex in 0 until group.length) {
            val fmt = group.getTrackFormat(trackIndex)
            val selected = group.isTrackSelected(trackIndex)
            val supported = group.isTrackSupported(trackIndex)
            val label = formatDisplayLanguage(fmt, subIdx, "Subtitle")
            val mime = fmt.sampleMimeType ?: ""

            sigBuilder.append("T:$groupIndex:$trackIndex:$selected;")
            subtitleList.add(
              mapOf(
                "id" to "$groupIndex:$trackIndex",
                "groupIndex" to groupIndex,
                "trackIndex" to trackIndex,
                "language" to (fmt.language ?: ""),
                "label" to label,
                "mimeType" to mime,
                "supported" to supported,
                "isSelected" to selected
              )
            )
            subIdx++
          }
        }
      }
    }

    val sig = sigBuilder.toString()
    if (sig == lastTracksSignature) return
    lastTracksSignature = sig

    onTracksChanged(
      mapOf(
        "audioTracks" to audioList,
        "subtitleTracks" to subtitleList
      )
    )
  }

  private fun guessSubtitleMimeType(url: String, explicitMime: String?): String {
    if (!explicitMime.isNullOrBlank()) return explicitMime
    val lower = url.lowercase(Locale.ROOT).substringBefore("?")
    return when {
      lower.endsWith(".vtt") -> MimeTypes.TEXT_VTT
      lower.endsWith(".ass") || lower.endsWith(".ssa") -> MimeTypes.TEXT_SSA
      lower.endsWith(".ttml") || lower.endsWith(".xml") -> MimeTypes.APPLICATION_TTML
      else -> MimeTypes.APPLICATION_SUBRIP
    }
  }

  private fun buildMediaSourceFactory(
    headers: Map<String, String>,
    disableCueSeek: Boolean
  ): DefaultMediaSourceFactory {
    var userAgent = DEFAULT_USER_AGENT
    val extraHeaders = mutableMapOf<String, String>()
    for ((k, v) in headers) {
      if (k.equals("User-Agent", ignoreCase = true)) {
        userAgent = v
      } else {
        extraHeaders[k] = v
      }
    }

    val httpFactory = CineBoxHttpDataSource.Factory(
      userAgent = userAgent,
      defaultHeaders = extraHeaders,
      allowLinearSkip = disableCueSeek,
      lowMemory = isLowMemoryDevice()
    )
    val dataSourceFactory = DefaultDataSource.Factory(context, httpFactory)
    val extractorsFactory = DefaultExtractorsFactory()
      .setTextTrackTranscodingEnabled(true)
    if (disableCueSeek) {
      extractorsFactory.setMatroskaExtractorFlags(MatroskaExtractor.FLAG_DISABLE_SEEK_FOR_CUES)
    } else {
      extractorsFactory.setConstantBitrateSeekingEnabled(true)
    }

    return DefaultMediaSourceFactory(dataSourceFactory, SameStreamExtractors(extractorsFactory))
  }

  private fun buildMediaItem(url: String, subtitles: List<ExternalSubtitleSpec>): MediaItem {
    val subConfigs = subtitles.map { sub ->
      MediaItem.SubtitleConfiguration.Builder(Uri.parse(sub.url))
        .setMimeType(sub.mimeType)
        .apply {
          if (!sub.language.isNullOrBlank()) setLanguage(sub.language)
          if (!sub.label.isNullOrBlank()) setLabel(sub.label)
        }
        .build()
    }

    return MediaItem.Builder()
      .setUri(Uri.parse(url))
      .setSubtitleConfigurations(subConfigs)
      .build()
  }

  fun loadSource(
    url: String,
    headers: Map<String, String>?,
    resumeMs: Double,
    subtitles: List<Map<String, Any>>?,
    preferredLang: String?,
    isSeekable: Boolean = true
  ) = runOnMain {
    initPlayer()
    val player = exoPlayer ?: return@runOnMain

    currentUrl = url
    currentHeaders = headers ?: emptyMap()
    preferredLanguage = preferredLang
    didRetryWithoutCues = false
    hasAppliedPreferredAudio = false
    lastTracksSignature = ""

    // Reset previous track overrides when loading a new source
    player.trackSelectionParameters = player.trackSelectionParameters
      .buildUpon()
      .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
      .clearOverridesOfType(C.TRACK_TYPE_TEXT)
      .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
      .build()

    currentSubtitles = (subtitles ?: emptyList()).mapNotNull { subMap ->
      val subUrl = subMap["url"] as? String ?: return@mapNotNull null
      ExternalSubtitleSpec(
        url = subUrl,
        mimeType = guessSubtitleMimeType(subUrl, subMap["mimeType"] as? String),
        language = subMap["language"] as? String,
        label = subMap["label"] as? String ?: subMap["name"] as? String
      )
    }.toMutableList()

    val mediaSourceFactory = buildMediaSourceFactory(currentHeaders, disableCueSeek = false)
    val mediaItem = buildMediaItem(url, currentSubtitles)
    val mediaSource = mediaSourceFactory.createMediaSource(mediaItem)

    val startMs = resumeMs.toLong().coerceAtLeast(0L)
    Log.d(TAG, "loadSource url=${url.take(90)} seekable=$isSeekable startMs=$startMs")
    if (startMs > 0L) {
      player.setMediaSource(mediaSource, startMs)
    } else {
      player.setMediaSource(mediaSource)
    }

    player.prepare()
    player.playWhenReady = true
  }

  fun play() = runOnMain {
    exoPlayer?.play()
  }

  fun pause() = runOnMain {
    exoPlayer?.pause()
  }

  fun seekTo(positionMs: Double) = runOnMain {
    val player = exoPlayer ?: return@runOnMain
    val target = positionMs.toLong().coerceAtLeast(0L)
    val dur = player.duration
    val clamped = if (dur != C.TIME_UNSET && dur > 0) target.coerceAtMost(dur) else target
    player.seekTo(clamped)
    emitProgress(player)
  }

  fun setPlaybackSpeed(speed: Double) = runOnMain {
    val clamped = speed.toFloat().coerceIn(0.25f, 3.0f)
    exoPlayer?.playbackParameters = PlaybackParameters(clamped)
  }

  fun setResizeMode(mode: String) = runOnMain {
    aspectRatioFrameLayout.resizeMode = when (mode.lowercase(Locale.ROOT)) {
      "cover", "zoom" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
      "stretch", "fill" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
      else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
    }
    post { requestLayout() }
  }

  fun selectAudioTrack(groupIndex: Int, trackIndex: Int) = runOnMain {
    val player = exoPlayer ?: return@runOnMain
    val group = player.currentTracks.groups.getOrNull(groupIndex) ?: return@runOnMain
    if (group.type != C.TRACK_TYPE_AUDIO || trackIndex !in 0 until group.length) return@runOnMain

    val override = TrackSelectionOverride(group.mediaTrackGroup, listOf(trackIndex))
    player.trackSelectionParameters = player.trackSelectionParameters
      .buildUpon()
      .setOverrideForType(override)
      .build()
  }

  fun selectSubtitleTrack(groupIndex: Int, trackIndex: Int) = runOnMain {
    val player = exoPlayer ?: return@runOnMain
    if (groupIndex < 0 || trackIndex < 0) {
      player.trackSelectionParameters = player.trackSelectionParameters
        .buildUpon()
        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        .build()
      return@runOnMain
    }

    val group = player.currentTracks.groups.getOrNull(groupIndex) ?: return@runOnMain
    if (group.type != C.TRACK_TYPE_TEXT || trackIndex !in 0 until group.length) return@runOnMain

    val override = TrackSelectionOverride(group.mediaTrackGroup, listOf(trackIndex))
    player.trackSelectionParameters = player.trackSelectionParameters
      .buildUpon()
      .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
      .setOverrideForType(override)
      .build()
  }

  fun addExternalSubtitle(
    url: String,
    mimeType: String?,
    language: String?,
    label: String?
  ) = runOnMain {
    val player = exoPlayer ?: return@runOnMain
    val activeUrl = currentUrl ?: return@runOnMain

    val wasPlaying = player.playWhenReady
    val currentPos = player.currentPosition.coerceAtLeast(0L)

    currentSubtitles.add(
      ExternalSubtitleSpec(
        url = url,
        mimeType = guessSubtitleMimeType(url, mimeType),
        language = language,
        label = label ?: "External Subtitle",
        selectOnLoad = true
      )
    )
    pendingSelectLastExternalSub = true

    val mediaSourceFactory = buildMediaSourceFactory(currentHeaders, disableCueSeek = didRetryWithoutCues)
    val mediaItem = buildMediaItem(activeUrl, currentSubtitles)
    val mediaSource = mediaSourceFactory.createMediaSource(mediaItem)

    if (player.isCurrentMediaItemSeekable && currentPos > 0L) {
      player.setMediaSource(mediaSource, currentPos)
    } else {
      player.setMediaSource(mediaSource)
    }
    player.prepare()
    player.playWhenReady = wasPlaying
  }

  fun releasePlayer() = runOnMain {
    stopProgressLoop()
    CineBoxPipBridge.isPlaying = false
    exoPlayer?.let { player ->
      player.removeListener(playerListener)
      player.clearVideoSurfaceView(surfaceView)
      player.release()
    }
    exoPlayer = null
    currentUrl = null
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    stopProgressLoop()
  }
}
