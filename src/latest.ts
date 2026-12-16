// One running computation and one replaceable target. A result for the
// current target can be reused even if the user reversed direction twice.
export function latestLevel<T extends { level: number }>(
  initial: T,
  send: (level: number) => void,
  publish: (result: T) => void,
) {
  let wanted = initial.level,
    running = false,
    displayed = initial.level;
  const cache = new Map<number, T>([[initial.level, initial]]);
  function pump() {
    if (wanted === displayed) return;
    const hit = cache.get(wanted);
    if (hit) {
      displayed = wanted;
      publish(hit);
    } else if (!running) {
      running = true;
      send(wanted);
    }
  }
  return {
    request(level: number) {
      wanted = level;
      pump();
    },
    finish(result: T) {
      running = false;
      if (cache.size >= 4) cache.delete(cache.keys().next().value!);
      cache.set(result.level, result);
      pump();
    },
  };
}
