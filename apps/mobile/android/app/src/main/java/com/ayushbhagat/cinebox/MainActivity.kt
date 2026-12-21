package com.ayushbhagat.cinebox
import expo.modules.splashscreen.SplashScreenManager

import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.os.StrictMode
import android.util.Rational
import android.view.KeyEvent
import androidx.annotation.RequiresApi

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper
import expo.modules.cineboxplayer.CineBoxPipBridge

private const val ACTION_PIP_CONTROL = "com.ayushbhagat.cinebox.PIP_CONTROL"
private const val EXTRA_PIP_CONTROL_TYPE = "control_type"

class MainActivity : ReactActivity() {
  private var pipReceiverRegistered = false

  private val pipControlReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action != ACTION_PIP_CONTROL) return
      val action = intent.getStringExtra(EXTRA_PIP_CONTROL_TYPE) ?: return
      CineBoxPipBridge.notifyPipAction(action)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Disable StrictMode FileUriExposedException to allow launching media players with local URIs
    val builder = StrictMode.VmPolicy.Builder()
    StrictMode.setVmPolicy(builder.build())

    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    // setTheme(R.style.AppTheme);
    // @generated begin expo-splashscreen - expo prebuild (DO NOT MODIFY) sync-f3ff59a738c56c9a6119210cb55f0b613eb8b6af
    SplashScreenManager.registerOnActivity(this)
    // @generated end expo-splashscreen
    super.onCreate(null)

    CineBoxPipBridge.onEnterPipRequested = { enterCineBoxPipMode() }
    CineBoxPipBridge.onUpdatePipActions = { updatePipParamsIfActive() }
  }

  override fun onStart() {
    super.onStart()
    if (!pipReceiverRegistered) {
      val filter = IntentFilter(ACTION_PIP_CONTROL)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(pipControlReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        @Suppress("UnspecifiedRegisterReceiverFlag")
        registerReceiver(pipControlReceiver, filter)
      }
      pipReceiverRegistered = true
    }
  }

  override fun onDestroy() {
    CineBoxPipBridge.onEnterPipRequested = null
    CineBoxPipBridge.onUpdatePipActions = null
    if (pipReceiverRegistered) {
      try {
        unregisterReceiver(pipControlReceiver)
      } catch (_: Throwable) {
      }
      pipReceiverRegistered = false
    }
    super.onDestroy()
  }

  private fun isPipEligible(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val isTv = packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    return !isTv && packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
  }

  @RequiresApi(Build.VERSION_CODES.O)
  private fun createPipAction(
    requestCode: Int,
    controlType: String,
    iconRes: Int,
    title: String
  ): RemoteAction {
    val intent = Intent(ACTION_PIP_CONTROL).apply {
      setPackage(packageName)
      putExtra(EXTRA_PIP_CONTROL_TYPE, controlType)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val pendingIntent = PendingIntent.getBroadcast(this, requestCode, intent, flags)
    return RemoteAction(Icon.createWithResource(this, iconRes), title, title, pendingIntent)
  }

  @RequiresApi(Build.VERSION_CODES.O)
  private fun buildPipParams(): PictureInPictureParams {
    val w = CineBoxPipBridge.videoWidth.coerceAtLeast(16)
    val h = CineBoxPipBridge.videoHeight.coerceAtLeast(9)
    val ratio = (w.toFloat() / h.toFloat()).coerceIn(0.45f, 2.35f)
    val rational = Rational((ratio * 100).toInt(), 100)

    val playPauseIcon = if (CineBoxPipBridge.isPlaying) {
      android.R.drawable.ic_media_pause
    } else {
      android.R.drawable.ic_media_play
    }
    val playPauseLabel = if (CineBoxPipBridge.isPlaying) "Pause" else "Play"

    val actions = listOf(
      createPipAction(101, "rewind", android.R.drawable.ic_media_rew, "Rewind"),
      createPipAction(102, "toggle_play", playPauseIcon, playPauseLabel),
      createPipAction(103, "forward", android.R.drawable.ic_media_ff, "Forward")
    )

    return PictureInPictureParams.Builder()
      .setAspectRatio(rational)
      .setActions(actions)
      .build()
  }

  private fun enterCineBoxPipMode(): Boolean {
    if (!isPipEligible() || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    return try {
      runOnUiThread {
        try {
          enterPictureInPictureMode(buildPipParams())
        } catch (_: Throwable) {
        }
      }
      true
    } catch (_: Throwable) {
      false
    }
  }

  private fun updatePipParamsIfActive() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode) {
      runOnUiThread {
        try {
          setPictureInPictureParams(buildPipParams())
        } catch (_: Throwable) {
        }
      }
    }
  }

  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (CineBoxPipBridge.isPlayerActive && CineBoxPipBridge.isPlaying && isPipEligible()) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        try {
          enterPictureInPictureMode(buildPipParams())
        } catch (_: Throwable) {
        }
      }
    }
  }

  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: Configuration
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    CineBoxPipBridge.notifyPipModeChanged(isInPictureInPictureMode)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (CineBoxPipBridge.isPlayerActive &&
      currentFocus?.getTag(com.facebook.react.R.id.react_test_id) == "cinebox-player-timeline" &&
      (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT || event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT)) {
      if (event.action == KeyEvent.ACTION_DOWN) {
        val action = if (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT) "timeline_left" else "timeline_right"
        CineBoxPipBridge.notifyMediaKey(action, event.repeatCount)
      }
      return true
    }
    if (CineBoxPipBridge.isPlayerActive && event.action == KeyEvent.ACTION_DOWN) {
      val mapped = when (event.keyCode) {
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "play_pause"
        KeyEvent.KEYCODE_MEDIA_PLAY -> "play"
        KeyEvent.KEYCODE_MEDIA_PAUSE -> "pause"
        KeyEvent.KEYCODE_MEDIA_REWIND -> "rewind"
        KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "forward"
        KeyEvent.KEYCODE_MEDIA_STOP -> "pause"
        else -> null
      }
      if (mapped != null) {
        CineBoxPipBridge.notifyMediaKey(mapped)
        return true
      }
    }
    return super.dispatchKeyEvent(event)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
