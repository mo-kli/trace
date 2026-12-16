// Snap the buffered rectangle to world-space tiles. Small pans then move the
// existing layer with a CSS transform without rebuilding the React tree.
export function windowBounds({
  transform: [x, y, z],
  width,
  height,
}: {
  transform: number[];
  width: number;
  height: number;
}) {
  const tile = 128;
  const pad = tile + 96 / z;
  return {
    left: Math.floor((-x / z - pad) / tile) * tile,
    top: Math.floor((-y / z - pad) / tile) * tile,
    right: Math.ceil(((width - x) / z + pad) / tile) * tile,
    bottom: Math.ceil(((height - y) / z + pad) / tile) * tile,
  };
}
type Bounds = ReturnType<typeof windowBounds>;
export function sameBounds(a: Bounds, b: Bounds) {
  return (
    a.left === b.left &&
    a.right === b.right &&
    a.top === b.top &&
    a.bottom === b.bottom
  );
}
// Both control points of our cubic routes are within the endpoints' bounds.
// Include edges whose endpoints are both outside but straddle the viewport.
export function intersects(
  view: Bounds,
  x: number,
  y: number,
  u: number,
  v: number,
) {
  return (
    Math.max(x, u) >= view.left &&
    Math.min(x, u) <= view.right &&
    Math.max(y, v) >= view.top &&
    Math.min(y, v) <= view.bottom
  );
}

// Preserve exact group sizes below file scale, then group updates by the
// thresholds used by the shared file cards.
export function sceneZoom(z: number) {
  if (z < 0.5) return z;
  if (z < 0.85) return 0.65;
  if (z <= 1.17) return 1;
  if (z <= 1.55) return 1.35;
  return 1.85;
}
