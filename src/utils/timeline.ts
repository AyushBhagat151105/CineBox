export function timelineTargetMs(position: number, duration: number, direction: -1 | 1, repeat: number) {
  const stepSeconds = repeat >= 20 ? 60 : repeat >= 8 ? 30 : 10;
  return Math.max(0, Math.min(duration, position + direction * stepSeconds * 1000));
}
