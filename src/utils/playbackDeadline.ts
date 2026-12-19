export function createPlaybackDeadline() {
  let current: ReturnType<typeof setTimeout> | undefined;

  function finish(command = current) {
    if (current === undefined || current !== command) return false;
    clearTimeout(current);
    current = undefined;
    return true;
  }

  function start(delayMs: number, onTimeout: () => void) {
    finish();
    const command = setTimeout(() => {
      if (finish(command)) onTimeout();
    }, delayMs);
    current = command;
    return command;
  }

  return {
    start,
    startIfIdle(delayMs: number, onTimeout: () => void) {
      if (current === undefined) start(delayMs, onTimeout);
    },
    finish,
  };
}
