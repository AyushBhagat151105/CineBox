package expo.modules.cineboxplayer

/**
 * Shared state bridge between MainActivity (PiP + media hardware keys)
 * and the CineBox Media3 Expo module without introducing reflection or circular Gradle deps.
 */
object CineBoxPipBridge {
  @Volatile
  var isPlayerActive: Boolean = false

  @Volatile
  var isPlaying: Boolean = false

  @Volatile
  var videoWidth: Int = 16

  @Volatile
  var videoHeight: Int = 9

  @Volatile
  var skipSeconds: Int = 10

  @Volatile
  var isInPipMode: Boolean = false

  @Volatile
  var onPipModeChanged: ((Boolean) -> Unit)? = null

  @Volatile
  var onPipAction: ((String) -> Unit)? = null

  @Volatile
  var onMediaKey: ((String, Int) -> Unit)? = null

  @Volatile
  var onEnterPipRequested: (() -> Boolean)? = null

  @Volatile
  var onUpdatePipActions: (() -> Unit)? = null

  fun notifyPipModeChanged(inPip: Boolean) {
    isInPipMode = inPip
    onPipModeChanged?.invoke(inPip)
  }

  fun notifyPipAction(action: String) {
    onPipAction?.invoke(action)
  }

  fun notifyMediaKey(action: String, repeatCount: Int = 0) {
    onMediaKey?.invoke(action, repeatCount)
  }
}
