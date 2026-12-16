// Stop at the fitted neighborhood. Ignore momentum from the gesture that
// arrived there, then require a deliberate second scroll to leave Focus.
export function focusStop() {
  let last = -Infinity,
    distance = 0;
  return {
    reset() {
      last = -Infinity;
      distance = 0;
    },
    push(now: number, pixels: number) {
      const first = !Number.isFinite(last);
      if (first) distance = 0;
      else if (now - last > 220 || distance > 0) distance += pixels;
      last = now;
      return distance >= 90;
    },
  };
}
