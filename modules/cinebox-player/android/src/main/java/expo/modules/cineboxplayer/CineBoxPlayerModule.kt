package expo.modules.cineboxplayer

import android.app.PictureInPictureParams
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.util.Rational
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CineBoxPlayerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CineBoxPlayer")

    Events("onPipModeChanged", "onPipAction", "onMediaKey")

    OnCreate {
      CineBoxPipBridge.onPipModeChanged = { inPip ->
        sendEvent("onPipModeChanged", mapOf("isInPictureInPicture" to inPip))
      }
      CineBoxPipBridge.onPipAction = { action ->
        sendEvent("onPipAction", mapOf("action" to action))
      }
      CineBoxPipBridge.onMediaKey = { action ->
        sendEvent("onMediaKey", mapOf("action" to action))
      }
    }

    OnDestroy {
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
