import type { FileInfo, index } from "./model";
type Links = ReturnType<typeof index>;

// Walk in either direction to find related changes (including shared callers).
// Keep one shortest path per change. Never truncate a path halfway.
export function neighborhood(
  files: FileInfo[],
  links: Links,
  focus: number,
  depth: number,
  context: boolean,
) {
  const ids = new Set([focus]);
  const parents = new Map([[focus, focus]]);
  let frontier = [focus];
  const limit = 12;
  for (let d = 0; d < depth && frontier.length && ids.size < limit; d++) {
    const next: number[] = [];
    for (const i of frontier) {
      for (const e of links[i]) {
        const j = e.from === i ? e.to : e.from;
        if (parents.has(j)) continue;
        parents.set(j, i);
        next.push(j);
      }
    }
    next.sort(
      (a, b) => Number(!!files[b].stats) - Number(!!files[a].stats) || a - b,
    );
    for (const j of next) {
      if (!context && !files[j].stats) continue;
      const path = [];
      for (let k = j; !ids.has(k); k = parents.get(k)!) path.push(k);
      if (path.length + ids.size <= limit)
        for (const k of path.reverse()) ids.add(k);
      if (ids.size === limit) break;
    }
    frontier = next;
  }
  return ids;
}

export function connections(ids: Set<number>, links: Links) {
  const grouped = new Map<
    string,
    { from: number; to: number; labels: string[] }
  >();
  for (const i of ids)
    for (const { from, to, label } of links[i]) {
      if (from !== i || !ids.has(to)) continue;
      const key = from + "-" + to;
      if (!grouped.has(key)) grouped.set(key, { from, to, labels: [] });
      grouped.get(key)!.labels.push(label);
    }
  return [...grouped.values()];
}
export const refCode = (i: number) => String(i + 1).padStart(2, "0");
