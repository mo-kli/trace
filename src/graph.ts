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

// Components of the change graph. Unchanged files are deliberately excluded:
// shared utility functions would otherwise merge unrelated areas of a PR.
export function clusters(changes: number[], links: Links) {
  const pending = new Set(changes),
    groups: number[][] = [],
    isolated: number[] = [];
  for (const root of changes) {
    if (!pending.delete(root)) continue;
    const group = [root];
    for (const i of group)
      for (const e of links[i]) {
        const other = e.from === i ? e.to : e.from;
        if (pending.delete(other)) group.push(other);
      }
    if (group.length > 1) groups.push(group);
    else isolated.push(root);
  }
  groups.sort((a, b) => b.length - a.length);
  return { groups, isolated };
}

export function changedLines(patch: string) {
  const rows: { line: number; sign: string; text: string; offset: number }[] =
    [];
  let n = 0,
    old = 0,
    offset = -1;
  for (const raw of patch.split("\n")) {
    const h = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if (h) {
      n = +h[2];
      old = +h[1];
      offset++;
      continue;
    }
    if (offset < 0) continue;
    offset++;
    if (raw.startsWith("+"))
      rows.push({ line: n++, sign: "+", text: raw.slice(1), offset });
    else if (raw.startsWith("-"))
      rows.push({ line: old++, sign: "-", text: raw.slice(1), offset });
    else if (raw.startsWith(" ")) {
      n++;
      old++;
    }
  }
  return rows;
}
