import type { FileInfo, index } from "./model";
type Links = ReturnType<typeof index>;
const structural =
  /^(?:[+−] )?(imports|includes|test import|header|header name|test name|type stub)$/;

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
    const strong = new Set<number>();
    for (const i of frontier) {
      for (const e of links[i]) {
        const j = e.from === i ? e.to : e.from;
        if (!structural.test(e.label)) strong.add(j);
        if (parents.has(j)) continue;
        parents.set(j, i);
        next.push(j);
      }
    }
    next.sort(
      (a, b) =>
        Number(!!files[b].stats) - Number(!!files[a].stats) ||
        Number(strong.has(b)) - Number(strong.has(a)) ||
        a - b,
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
      grouped.get(key)!.labels.push(label ?? "");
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
// Use code evidence instead of filename conventions. A shared import-only
// target remains navigable, but should rarely represent executable behavior.
export function behavior(f: FileInfo, edges: Links[number]) {
  if (f.importance !== undefined) return f.importance;
  if (f.signals?.includes("Same syntax tree")) return 0.08;
  if (f.signals?.includes("Decision logic")) return 1;
  if (f.topics.length) return 0.95;
  if (f.path.endsWith(".msg")) return 0.65;
  const functions = f.symbols.some((s) => s.kind === "Function");
  // Enum members are assignments too. A changed value may affect compatibility,
  // but it is a poor execution anchor unless the module also contains behavior.
  if (
    !functions &&
    f.symbols.some(
      (s) =>
        s.kind === "Class" &&
        /\b(Enum|IntEnum|StrEnum|Flag|IntFlag)\b/.test(s.signature),
    )
  )
    return 0.035;
  if (
    !functions &&
    edges.length &&
    edges.every((e) => structural.test(e.label))
  )
    return 0.04;
  if (f.signals?.includes("State, calls or outputs")) return 0.9;
  if (functions) return 0.72;
  if (f.calls.length) return 0.52;
  return 0.25;
}
export function clusterLayout(
  members: number[],
  links: Links,
  files?: FileInfo[],
) {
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
  const weights = new Map<number, Map<number, number>>();
  const strength = new Map<number, number>();
  for (const i of members) {
    const w = new Map<number, number>();
    for (const e of links[i]) {
      const j = e.from === i ? e.to : e.from;
      if (!ids.has(j)) continue;
      const value = structural.test(e.label) ? 0.12 : 1;
      w.set(j, Math.max(w.get(j) ?? 0, value));
    }
    weights.set(i, w);
    strength.set(
      i,
      [...w.values()].reduce((a, b) => a + b, 0),
    );
  }
  let rank = new Map<number, number>(members.map((i) => [i, 1]));
  let maxDegree = 1;
  for (const degree of strength.values())
    maxDegree = Math.max(maxDegree, degree);
  // PageRank scaled to mean 1. Clusters are connected, with no dangling nodes.
  for (let round = 0; round < 32; round++) {
    const next = new Map<number, number>();
    let diff = 0;
    for (const [i, ns] of neighbors) {
      let r = 0.15;
      for (const j of ns)
        r += (0.85 * rank.get(j)! * weights.get(i)!.get(j)!) / strength.get(j)!;
      diff += Math.abs(rank.get(i)! - r);
      next.set(i, r);
    }
    rank = next;
    if (diff < 1e-6 * ids.size) break;
  }
  let peak = 0;
  for (const v of rank.values()) peak = Math.max(v, peak);
  const score = (i: number) => {
    const central =
      (0.6 * rank.get(i)!) / peak + (0.4 * strength.get(i)!) / maxDegree;
    return files
      ? behavior(files[i], links[i]) * (0.45 + 0.55 * central)
      : central;
  };
  const scores = new Map(members.map((i) => [i, score(i)]));
  const ordered = [...members].sort(
    (a, b) => scores.get(b)! - scores.get(a)! || a - b,
  );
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
      if (
        files &&
        hubs.length &&
        scores.get(id)! < scores.get(ordered[0])! * 0.13
      )
        continue;
      const ns = neighbors.get(id)!;
      if (!ns.size) continue;
      let uncovered = 0;
      for (const j of ns) if ((distance.get(j) ?? Infinity) > 1) uncovered++;
      if (
        hubs.length &&
        (ns.size < 2 || (!uncovered && (distance.get(id) ?? 0) <= 1))
      )
        continue;
      const value =
        scores.get(id)! *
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
  // Feature maps can contain disconnected components or only isolated edits.
  // Pack whole unclaimed components into bounded layout slots without adding edges.
  const unclaimed = ordered.filter((i) => !owner.has(i));
  const slotsLeft = Math.max(1, budget - hubs.length);
  const target = Math.ceil(unclaimed.length / slotsLeft);
  let group = -1,
    size = 0,
    added = 0;
  for (const id of unclaimed) {
    if (owner.has(id)) continue;
    if (!added || (size >= target && added < slotsLeft)) {
      group = id;
      hubs.push(id);
      size = 0;
      added++;
    }
    const component = [id];
    owner.set(id, group);
    for (const i of component) {
      for (const j of neighbors.get(i)!) {
        if (owner.has(j)) continue;
        owner.set(j, group);
        component.push(j);
      }
    }
    size += component.length;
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
  // Partition along real graph branches. Keep incoming paths above the
  // representative and outgoing paths below it, like the Focus graph.
  const points = new Map<number, { x: number; y: number }>();
  const priority = new Map(ordered.map((id, k) => [id, k]));
  const outgoing = new Map(
    members.map((i) => [
      i,
      new Set(links[i].filter((e) => e.from === i).map((e) => e.to)),
    ]),
  );
  function build(ids: number[]): Branch {
    const hub = ids[0];
    const node: Branch = {
      hub,
      files: ids,
      x: 0,
      y: 0,
      width: 300,
      height: 210,
      children: [],
    };
    if (ids.length === 1) return node;
    const pending = new Set(ids.slice(1));
    const above: number[] = [],
      below: number[] = [];
    const queue = [hub],
      upstream = new Set<number>();
    for (const i of queue) {
      for (const j of neighbors.get(i)!) {
        if (!pending.delete(j)) continue;
        queue.push(j);
        if (i === hub ? !outgoing.get(i)!.has(j) : upstream.has(i))
          upstream.add(j);
        (upstream.has(j) ? above : below).push(j);
      }
    }
    // A partition may contain siblings joined through a parent outside it.
    if (pending.size === ids.length - 1) {
      // Sibling leaves share the same external parent. Stack their
      // cards in a short column instead of inventing a dependency.
      const cols = ids.length <= 12 ? 1 : Math.ceil(ids.length / 12),
        rows = Math.ceil(ids.length / cols);
      node.width = cols * 300;
      node.height = rows * 210;
      for (let i = 0; i < cols; i++) {
        const part = ids.slice(i * rows, (i + 1) * rows);
        if (!part.length) continue;
        if (cols === 1) {
          part.forEach((id, j) =>
            node.children.push({
              ...build([id]),
              y: (j - (rows - 1) / 2) * 210,
            }),
          );
        } else
          node.children.push({ ...build(part), x: (i - (cols - 1) / 2) * 300 });
      }
      return node;
    }
    below.push(...pending);
    const center = build([hub]);
    if (ids.length > 12) {
      center.width = 900;
      center.height = 540;
      node.width = center.width;
      node.height = center.height;
    }
    node.children.push(center);
    for (const side of [above, below]) {
      if (!side.length) continue;
      const size =
        side.length <= 5
          ? 1
          : Math.ceil(
              side.length / Math.min(5, Math.ceil(Math.sqrt(side.length))),
            );
      const row: Branch[] = [];
      for (let k = 0; k < side.length; k += size) {
        const group = side
          .slice(k, k + size)
          .sort((a, b) => priority.get(a)! - priority.get(b)!);
        row.push(build(group));
      }
      const width = row.reduce((n, c) => n + c.width, 0);
      const height = Math.max(...row.map((c) => c.height));
      let x = -width / 2;
      for (const c of row) {
        c.x = x + c.width / 2;
        c.y =
          center.y +
          (above === side ? -1 : 1) * (center.height / 2 + c.height / 2);
        x += c.width;
        node.children.push(c);
      }
      node.width = Math.max(node.width, width);
      node.height += height;
      for (const c of node.children)
        c.y += ((above === side ? 1 : -1) * height) / 2;
    }
    return node;
  }
  const blocks = slots.map((hub) => ({
    ...build([
      hub,
      ...ordered.filter((i) => i !== hub && owner.get(i) === hub),
    ]),
    degree: neighbors.get(hub)!.size,
  }));
  const cellW = Math.max(...blocks.map((b) => b.width)) + 140;
  const cellH = Math.max(...blocks.map((b) => b.height)) + 140;
  function place(n: Branch, x: number, y: number) {
    n.x += x;
    n.y += y;
    if (!n.children.length) points.set(n.hub, { x: n.x, y: n.y });
    for (const c of n.children) place(c, n.x, n.y);
  }
  blocks.forEach((b, k) =>
    place(b, ((k % cols) + 0.5) * cellW, (Math.floor(k / cols) + 0.5) * cellH),
  );
  return {
    points,
    blocks,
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
export type Branch = {
  hub: number;
  files: number[];
  x: number;
  y: number;
  width: number;
  height: number;
  children: Branch[];
};

// Assign each patch line once, even when several statements share a line.
// Pair replacements in order. A removal without a surviving line is a
// gap before the next statement, never evidence that statement was edited.
export function flowChanges(
  patch: string,
  deleted: boolean,
  steps: { line: number; end: number }[],
  reachable: Set<number>,
  last: number,
  anchors?: Map<number, number>,
) {
  const ids = [...reachable]
    .filter((i) => steps[i].line)
    .sort(
      (a, b) => steps[a].line - steps[b].line || steps[a].end - steps[b].end,
    );
  const counts = steps.map(() => ({ added: 0, removed: 0, gap: 0 }));
  const first = steps[ids[0]].line;
  let old = 0,
    head = 0,
    removed = 0;
  function mark(line: number, kind: "added" | "removed" | "gap", amount = 1) {
    if (line < first || line > last) return;
    const i =
      ids.find((i) => steps[i].line <= line && steps[i].end >= line) ??
      ids.find((i) => steps[i].line > line) ??
      ids[ids.length - 1];
    if (anchors && !anchors.has(i)) anchors.set(i, line);
    counts[i][kind] += amount;
  }
  function flush() {
    if (removed) mark(head, "gap", removed);
    removed = 0;
  }
  for (const row of patch.split("\n")) {
    const h = row.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if (h) {
      flush();
      old = +h[1];
      head = +h[2];
      continue;
    }
    if (!head && !old) continue;
    if (row.startsWith("-")) {
      if (deleted) mark(old, "removed");
      else removed++;
      old++;
    } else if (row.startsWith("+")) {
      if (!deleted) {
        mark(head, "added");
        if (removed) {
          mark(head, "removed");
          removed--;
        }
      }
      head++;
    } else if (row.startsWith(" ")) {
      flush();
      old++;
      head++;
    }
  }
  flush();
  return counts;
}

// Project links onto the visible partition. Keep both directions distinct.
export function projection(
  nodes: Branch[],
  routes: ReturnType<typeof connections>,
) {
  const owners = new Map<number, Branch>();
  for (const node of nodes) for (const id of node.files) owners.set(id, node);
  const edges = new Map<
    string,
    { a: Branch; b: Branch; count: number; label: string }
  >();
  const evidence = new Map<string, Set<string>>();
  const tag = (v: string) =>
    (v.match(/^[+−] /)?.[0] ?? "") +
    (v === "result" || v.endsWith(" result") ? "result" : "call");
  for (const { from, to, labels } of routes) {
    const a = owners.get(from)!,
      b = owners.get(to)!;
    if (a === b) continue;
    const key = a.hub + ":" + b.hub;
    const edge = edges.get(key);
    if (edge) {
      edge.count++;
      // Keep representative evidence for each direction and change type in a bundle.
      const seen = evidence.get(key)!;
      for (const l of labels) {
        const kind = tag(l);
        if (!seen.has(kind)) {
          edge.label += ", " + l;
          seen.add(kind);
        }
      }
    } else {
      edges.set(key, { a, b, count: 1, label: labels.join(", ") });
      evidence.set(key, new Set(labels.map(tag)));
    }
  }
  return { owners, edges: [...edges.values()] };
}

// Attribute both sides independently using syntax ranges. A nested function
// owns its body, so its parent's line counts do not duplicate the edits.
export function functionEdits(file: FileInfo, patch: string) {
  const current = file.symbols.filter((s) => s.kind === "Function");
  const base =
    file.status === "Deleted"
      ? current
      : file.before.filter((s) => s.kind === "Function");
  const rows = changedLines(patch);
  function collect(symbols: typeof current, sign: string) {
    const results = symbols.map(() => ({ count: 0, sample: "", offset: 0 }));
    const stack: number[] = [];
    let k = 0;
    for (const row of rows) {
      if (row.sign !== sign) continue;
      while (k < symbols.length && symbols[k].line <= row.line) stack.push(k++);
      while (
        stack.length &&
        (symbols[stack[stack.length - 1]].end ?? 0) < row.line
      )
        stack.pop();
      if (!stack.length) continue;
      const hit = results[stack[stack.length - 1]];
      if (!hit.count++) hit.offset = row.offset;
      if (!hit.sample && row.text.trim()) hit.sample = row.text.trim();
    }
    return results;
  }
  const added = collect(current, "+"),
    removed = collect(base, "-");
  const used = new Set<number>(),
    pairs = new Map<number, number>();
  // Match exact overloads first, then changed signatures with the same name.
  for (const field of ["signature", "name"] as const) {
    const pool = new Map<string, number[]>();
    for (let i = base.length - 1; i >= 0; i--) {
      if (used.has(i)) continue;
      const key = base[i][field];
      if (!pool.has(key)) pool.set(key, []);
      pool.get(key)!.push(i);
    }
    current.forEach((s, i) => {
      if (pairs.has(i)) return;
      const old = pool.get(s[field])?.pop();
      if (old !== undefined) {
        pairs.set(i, old);
        used.add(old);
      }
    });
  }
  function entry(k: number, old: number) {
    const plus = added[k],
      minus = removed[old];
    const a = plus?.count ?? 0,
      d = minus?.count ?? 0;
    return {
      k,
      symbol: k < 0 ? base[old] : current[k],
      added: a,
      removed: d,
      offset: minus?.offset,
      volume: a + d,
      sample: plus?.sample
        ? "+ " + plus.sample
        : minus?.sample
          ? "− " + minus.sample
          : "",
    };
  }
  return [
    ...current.map((_, k) => entry(k, pairs.get(k) ?? -1)),
    ...base.flatMap((_, i) =>
      !used.has(i) && removed[i].count ? [entry(-1, i)] : [],
    ),
  ].sort((a, b) => b.volume - a.volume || a.symbol.line - b.symbol.line);
}

// Source keeps its own line numbering. Removed-only runs sit on a boundary
// instead of consuming rows, with offsets relative to the first diff header.
export function sourceMarks(patch: string, deleted: boolean, last: number) {
  const marks = new Map<
    number,
    { sign: string; offset: number; title: string; gap?: boolean }
  >();
  let head = 0,
    old = 0,
    index = -1,
    removed = 0,
    added = 0,
    start = 0;
  function flush() {
    if (!deleted && removed && !added) {
      const after = head > last;
      const line = Math.max(1, Math.min(head, last));
      const prior = marks.get(line);
      marks.set(line, {
        sign: "−" + (removed + (prior?.gap ? Number(prior.sign.slice(1)) : 0)),
        offset: prior?.gap ? prior.offset : start,
        title: prior?.gap
          ? "Lines removed before and after this line · Open diff"
          : removed +
            (removed === 1 ? " line removed " : " lines removed ") +
            (after ? "after" : "before") +
            " this line · Open diff",
        gap: true,
      });
    }
    removed = added = 0;
  }
  for (const row of patch.split("\n")) {
    const h = row.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if (h) {
      flush();
      old = +h[1];
      head = +h[2];
      index++;
      continue;
    }
    if (index < 0) continue;
    index++;
    if (row.startsWith("-")) {
      if (!removed) start = index;
      if (deleted)
        marks.set(old, {
          sign: "−",
          offset: index,
          title: "Deleted line · Open diff",
        });
      removed++;
      old++;
    } else if (row.startsWith("+")) {
      const changed = added < removed;
      marks.set(head, {
        sign: changed ? "~" : "+",
        offset: changed ? start : index,
        title: changed ? "Modified line · Open diff" : "Added line · Open diff",
      });
      added++;
      head++;
    } else if (row.startsWith(" ")) {
      flush();
      old++;
      head++;
    }
  }
  flush();
  return marks;
}

// Merge removed lines into the complete source without renumbering surviving
// lines. Each inserted row retains its base line number and patch offset.
export function flowSource(source: string, patch: string) {
  const rows: {
    text: string;
    n: number;
    old: number;
    mark: string;
    offset?: number;
  }[] = [];
  const lines = source.split("\n");
  let next = 1,
    head = 0,
    old = 0,
    offset = -1;
  function copyBefore(limit: number) {
    while (next < limit && next <= lines.length)
      rows.push({ text: lines[next - 1], n: next++, old: 0, mark: " " });
  }
  for (const raw of patch.split("\n")) {
    const h = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (h) {
      old = +h[1];
      head = +h[2] + (h[3] === "0" ? 1 : 0);
      offset++;
      continue;
    }
    if (offset < 0) continue;
    offset++;
    if (raw.startsWith("-")) {
      copyBefore(head);
      rows.push({ text: raw.slice(1), old: old++, n: 0, mark: "-", offset });
    } else if (raw.startsWith("+")) {
      copyBefore(head);
      rows.push({
        text: lines[head - 1] ?? raw.slice(1),
        n: head++,
        old: 0,
        mark: "+",
        offset,
      });
      next = head;
    } else if (raw.startsWith(" ")) {
      head++;
      old++;
    }
  }
  copyBefore(lines.length + 1);
  return rows;
}
