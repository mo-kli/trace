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

// Treat a dependency as a single undirected tie for navigation. Keep the
// original directed graph for inspecting callers and downstream consumers.
export function clusterLayout(members: number[], links: Links) {
  const ids = new Set(members);
  const neighbors = new Map(
    members.map((i) => [
      i,
      new Set(
        links[i]
          .map((e) => (e.from === i ? e.to : e.from))
          .filter((j) => ids.has(j) && j !== i),
      ),
    ]),
  );
  let rank = new Map<number, number>(members.map((i) => [i, 1]));
  let maxDegree = 1;
  for (const ns of neighbors.values()) maxDegree = Math.max(maxDegree, ns.size);
  // PageRank scaled to mean 1. Clusters are connected, with no dangling nodes.
  for (let round = 0; round < 32; round++) {
    const next = new Map<number, number>();
    let diff = 0;
    for (const [i, ns] of neighbors) {
      let r = 0.15;
      for (const j of ns) r += (0.85 * rank.get(j)!) / neighbors.get(j)!.size;
      diff += Math.abs(rank.get(i)! - r);
      next.set(i, r);
    }
    rank = next;
    if (diff < 1e-6 * ids.size) break;
  }
  let peak = 0;
  for (const v of rank.values()) peak = Math.max(v, peak);
  const score = (i: number) =>
    (0.6 * rank.get(i)!) / peak + (0.4 * neighbors.get(i)!.size) / maxDegree;
  const ordered = [...members].sort((a, b) => score(b) - score(a) || a - b);
  const hubs: number[] = [];
  const budget = Math.min(9, Math.ceil(Math.sqrt(ids.size / 4)));
  // Reward distance from prior seeds, but allow adjacent hubs with their
  // own fan-out. Stop when every file is represented within one hop.
  const distance = new Map<number, number>();
  while (hubs.length < budget) {
    let best = -1,
      weight = 0;
    for (const id of ordered) {
      if (distance.get(id) === 0) continue;
      const ns = neighbors.get(id)!;
      let uncovered = 0;
      for (const j of ns) if ((distance.get(j) ?? Infinity) > 1) uncovered++;
      if (
        hubs.length &&
        (ns.size < 2 || (!uncovered && (distance.get(id) ?? 0) <= 1))
      )
        continue;
      const value =
        score(id) *
        (1 + Math.log1p(distance.get(id) ?? 0)) *
        (0.5 + uncovered / ns.size);
      if (value > weight) {
        weight = value;
        best = id;
      }
    }
    if (best < 0) break;
    hubs.push(best);
    const frontier = [best];
    distance.set(best, 0);
    for (const i of frontier)
      for (const j of neighbors.get(i)!) {
        const d = distance.get(i)! + 1;
        if (d < (distance.get(j) ?? Infinity)) {
          distance.set(j, d);
          frontier.push(j);
        }
      }
  }
  const owner = new Map<number, number>();
  const queue = [...hubs];
  for (const h of hubs) owner.set(h, h);
  for (const i of queue)
    for (const j of neighbors.get(i)!) {
      if (!owner.has(j)) {
        owner.set(j, owner.get(i)!);
        queue.push(j);
      }
    }
  const cols = Math.ceil(Math.sqrt(hubs.length * 0.72));
  const bridges = new Map<string, { a: number; b: number; count: number }>();
  for (const [i, ns] of neighbors)
    for (const j of ns) {
      if (i >= j) continue;
      const a = Math.min(owner.get(i)!, owner.get(j)!),
        b = Math.max(owner.get(i)!, owner.get(j)!);
      if (a === b) continue;
      const key = a + "-" + b;
      if (!bridges.has(key)) bridges.set(key, { a, b, count: 0 });
      bridges.get(key)!.count++;
    }

  // Keep strongly linked groups close while keeping hub sizes comparable.
  // At most nine slots allow an inexpensive pairwise swap pass.
  const slots = [...hubs];
  const cost = () => {
    let total = 0;
    for (const { a, b, count } of bridges.values()) {
      const i = slots.indexOf(a),
        j = slots.indexOf(b);
      const dx = (i % cols) - (j % cols),
        dy = Math.floor(i / cols) - Math.floor(j / cols);
      total += count * (dx * dx + dy * dy);
    }
    return total;
  };
  let bestCost = cost();
  for (let pass = 0; pass < slots.length; pass++) {
    const before = bestCost;
    for (let i = 0; i < slots.length; i++)
      for (let j = i + 1; j < slots.length; j++) {
        [slots[i], slots[j]] = [slots[j], slots[i]];
        const candidate = cost();
        if (candidate < bestCost) bestCost = candidate;
        else [slots[i], slots[j]] = [slots[j], slots[i]];
      }
    if (before === bestCost) break;
  }
  const blocks = slots.map((hub) => {
    const files = [
      hub,
      ...ordered.filter((i) => i !== hub && owner.get(i) === hub),
    ];
    const across = Math.ceil(Math.sqrt(files.length * 0.41));
    return {
      hub,
      files,
      across,
      degree: neighbors.get(hub)!.size,
      width: across * 200 + 16,
      height: Math.ceil(files.length / across) * 76 + 52,
      x: 0,
      y: 0,
    };
  });
  const cellW = Math.max(...blocks.map((b) => b.width)) + 80;
  const cellH = Math.max(...blocks.map((b) => b.height)) + 80;
  const points = new Map<number, { x: number; y: number }>();
  const centers = new Map<number, { x: number; y: number }>();
  for (const [k, b] of blocks.entries()) {
    const cx = ((k % cols) + 0.5) * cellW,
      cy = (Math.floor(k / cols) + 0.5) * cellH;
    centers.set(b.hub, { x: cx, y: cy });
    b.x = cx - b.width / 2;
    b.y = cy - b.height / 2;
    b.files.forEach((i, j) =>
      points.set(i, {
        x: b.x + 16 + (j % b.across) * 200,
        y: b.y + 40 + Math.floor(j / b.across) * 76,
      }),
    );
  }
  return {
    points,
    blocks,
    centers,
    owner,
    neighbors,
    ordered,
    bridges: [...bridges.values()],
    cellW,
    cellH,
    width: cols * cellW,
    height: Math.ceil(hubs.length / cols) * cellH,
  };
}
