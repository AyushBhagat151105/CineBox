// Resize the iframe viewport without reloading the player or stretching the picture.
export function embedSize(width: number, height: number, fill: boolean, controlsVisible = false) {
  if (!fill || controlsVisible) return { width, height };
  return {
    width: Math.max(width, Math.ceil(height * 16 / 9)),
    height: Math.max(height, Math.ceil(width * 9 / 16)),
  };
}
