import type { FileInfo, Sym } from "./model";
import type { Link } from "./architecture";
export type Change = Link & { delta: "+" | "−" | "=" };
export function evidence(
  files: FileInfo[],
  before: Link[][],
  after: Link[][],
  hidden: Set<number>,
) {
  const rows: Change[] = [];
  const ids = new Set<number>();
  files.forEach((f, i) => {
    if (hidden.has(i)) return;
    if (f.stats) ids.add(i);
    const outgoing = (list: Link[]) =>
      list.filter(
        (e) =>
          e.from === i && !hidden.has(e.to) && (f.stats || files[e.to].stats),
      );
    const key = (e: Link) => e.to + " " + e.label;
    const old = new Map(outgoing(before[i]).map((e) => [key(e), e]));
    for (const e of outgoing(after[i]))
      rows.push({ ...e, delta: old.delete(key(e)) ? "=" : "+" });
    for (const e of old.values()) rows.push({ ...e, delta: "−" });
  });
  for (const r of rows) {
    ids.add(r.from);
    ids.add(r.to);
  }
  return { ids: [...ids], rows };
}
export function declarations(f: FileInfo) {
  if (!f.stats) return [];
  return membersOf(f)
    .filter((m) => m.changed)
    .map(({ prior, current }) => ({ prior, current }));
}
export function membersOf(f: FileInfo) {
  const signatures = (syms: Sym[]) => {
    const result = new Map<string, Sym>(),
      counts = new Map<string, number>();
    let scope: Sym | undefined;
    for (const s of syms) {
      if (scope && (scope.end ?? scope.line) < s.line) scope = undefined;
      const name = [scope?.name, s.kind, s.name].join("/");
      const n = counts.get(name) ?? 0;
      counts.set(name, n + 1);
      result.set(name + "/" + n, s);
      if (s.kind === "Class") scope = s;
    }
    return result;
  };
  const old = signatures(
    !f.stats || f.status === "Deleted" ? f.symbols : f.before,
  );
  const next = signatures(f.status === "Deleted" ? [] : f.symbols);
  return [...new Set([...old.keys(), ...next.keys()])].flatMap((key) => {
    const prior = old.get(key),
      current = next.get(key);
    const sym = (current ?? prior)!;
    return [
      {
        prior,
        current,
        changed: prior?.signature !== current?.signature,
        scope:
          sym.kind === "Class"
            ? sym.name
            : key.split("/")[0] || sym.name.split("::").slice(0, -1).join("::"),
      },
    ];
  });
}
export type Area = {
  name: string;
  ids: number[];
  changed: number[];
  plus: number;
  minus: number;
  api: number;
};
export type Pair = {
  from: number;
  to: number;
  items: Change[];
  added: number;
  removed: number;
};
export function project(files: FileInfo[], ids: number[], rows: Change[]) {
  const groups = new Map<string, number[]>();
  let depth = 0;
  const paths = ids.map((i) => files[i].path.split("/"));
  while (
    paths.length &&
    paths.every((p) => p.length > depth + 1 && p[depth] === paths[0][depth])
  )
    depth++;
  paths.forEach((path, k) => {
    const key = path.slice(0, depth + 1).join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(ids[k]);
  });
  const ordered = [...groups].sort(([a], [b]) => a.localeCompare(b));
  const areas: Area[] = [];
  const owner = new Map<number, number>();
  // Collapse sibling ranges, never discard files or links at the overview level.
  const step = Math.ceil(ordered.length / 16);
  for (let i = 0; i < ordered.length; i += step) {
    const part = ordered.slice(i, i + step);
    const members = part.flatMap(([, items]) => items);
    const changed = members.filter((id) => files[id].stats);
    let plus = 0,
      minus = 0,
      api = 0;
    for (const id of members) {
      owner.set(id, areas.length);
      const f = files[id];
      plus += Number(f.stats?.[0]) || 0;
      minus += Number(f.stats?.[1]) || 0;
      api += declarations(f).length;
    }
    const name =
      part.length === 1
        ? part[0][0]
        : part[0][0].split("/").pop() +
          " … " +
          part.at(-1)![0].split("/").pop();
    areas.push({ name, ids: members, changed, plus, minus, api });
  }
  const pairs = new Map<string, Pair>();
  for (const e of rows) {
    const from = owner.get(e.from),
      to = owner.get(e.to);
    if (from === undefined || to === undefined) continue;
    const key = from + "-" + to;
    if (!pairs.has(key))
      pairs.set(key, { from, to, items: [], added: 0, removed: 0 });
    const p = pairs.get(key)!;
    p.items.push(e);
    if (e.delta === "+") p.added++;
    if (e.delta === "−") p.removed++;
  }
  return { areas, pairs };
}

// Balanced binary partitions keep tile positions deterministic for a comparison.
export function tiles(areas: Area[]) {
  const result: { left: string; top: string; width: string; height: string }[] =
    [];
  const weights = areas.map((a) => Math.sqrt(1 + a.plus + a.minus));
  function divide(
    start: number,
    end: number,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    if (end - start === 1) {
      result.push({
        left: x + "%",
        top: y + "%",
        width: w + "%",
        height: h + "%",
      });
      return;
    }
    const total = weights.slice(start, end).reduce((a, b) => a + b, 0);
    let cut = start + 1,
      sum = weights[start];
    while (cut < end - 1 && sum + weights[cut] / 2 < total / 2)
      sum += weights[cut++];
    const r = sum / total;
    if (w * 1.5 >= h) {
      divide(start, cut, x, y, w * r, h);
      divide(cut, end, x + w * r, y, w * (1 - r), h);
    } else {
      divide(start, cut, x, y, w, h * r);
      divide(cut, end, x, y + h * r, w, h * (1 - r));
    }
  }
  if (areas.length) divide(0, areas.length, 0, 0, 100, 100);
  return result;
}

// One shortest path per reachable file. Never mix revisions in one path.
export function propagation(
  graph: Link[][],
  root: number,
  hidden: Set<number>,
  outbound: boolean,
  depth: number,
) {
  const seen = new Set([root]);
  const paths = [{ id: root, steps: [] as Link[] }];
  for (let k = 0; k < paths.length; k++) {
    const { id, steps } = paths[k];
    if (steps.length >= depth) break;
    for (const edge of graph[id]) {
      if ((outbound ? edge.from : edge.to) !== id) continue;
      const next = outbound ? edge.to : edge.from;
      if (hidden.has(next) || seen.has(next)) continue;
      seen.add(next);
      paths.push({ id: next, steps: [...steps, edge] });
    }
  }
  return paths.slice(1);
}

// Restrict patch analysis to one hop. Prefer calls and corroborated links.
export function sliceScope(
  files: FileInfo[],
  before: Link[][],
  after: Link[][],
  hidden: Set<number>,
  focus: number,
) {
  const weights = new Map<number, number>();
  if (files[focus].stats) weights.set(focus, Infinity);
  for (const graph of [before, after])
    for (const e of graph[focus]) {
      const id = e.from === focus ? e.to : e.from;
      if (files[id].stats && !hidden.has(id))
        weights.set(
          id,
          (weights.get(id) ?? 0) + (e.label.endsWith("()") ? 5 : 1),
        );
    }
  return [...weights.keys()].sort(
    (a, b) =>
      weights.get(b)! - weights.get(a)! ||
      files[a].path.localeCompare(files[b].path),
  );
}
