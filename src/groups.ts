import type { FileInfo, Review } from "./model";
import type { Link } from "./architecture";

// Prefer direct relationships and keep high-degree utilities from absorbing an entire review.
export function groupChanges(files: FileInfo[], links: Link[][]) {
  const ids = files.flatMap((f, i) => (f.stats ? [i] : []));
  const owner = new Map(ids.map((i) => [i, [i]]));
  const edges = ids
    .flatMap((i) =>
      links[i]
        .filter((e) => e.from === i && owner.has(e.to))
        .map((e) => {
          const weight = /header|implementation|stub|test|counterpart/.test(
            e.label,
          )
            ? 12
            : files[e.to].path.endsWith(".msg") ||
                files[i].path.endsWith(".msg")
              ? 8
              : e.label.endsWith("()")
                ? 5
                : 2;
          return { ...e, score: weight / Math.sqrt(1 + links[e.to].length) };
        }),
    )
    .sort((a, b) => b.score - a.score);
  // Group sibling callers together before joining a high fan-in provider.
  const siblings = new Map<string, number[]>();
  for (const i of ids) {
    const outbound = links[i].filter((e) => e.from === i && owner.has(e.to));
    if (
      !outbound.length ||
      outbound.some((e) => e.to !== outbound[0].to) ||
      links[outbound[0].to].length < 12
    )
      continue;
    const path = files[i].path;
    const key = JSON.stringify([
      path.slice(0, path.lastIndexOf("/") + 1),
      outbound[0].to,
    ]);
    let chunk = siblings.get(key);
    if (!chunk || chunk.length >= 100) siblings.set(key, (chunk = []));
    chunk.push(i);
    owner.set(i, chunk);
  }
  for (const e of edges) {
    const a = owner.get(e.from)!,
      b = owner.get(e.to)!;
    if (a === b || a.length + b.length > 12 || e.score < 0.65) continue;
    a.push(...b);
    for (const j of b) owner.set(j, a);
  }
  const buckets = new Map<string, number[]>();
  for (const i of ids) {
    if (owner.get(i)!.length > 1 || links[i].length) continue;
    const path = files[i].path,
      key =
        path.slice(0, path.lastIndexOf("/") + 1) + "|" + path.split(".").pop();
    let bucket = buckets.get(key);
    if (!bucket || bucket.length >= 8) buckets.set(key, (bucket = []));
    bucket.push(i);
    owner.set(i, bucket);
  }
  const groups = [...new Set(owner.values())];
  const deps = new Map(groups.map((g) => [g, new Set<number[]>()]));
  for (const e of edges) {
    let a = owner.get(e.from)!,
      b = owner.get(e.to)!;
    if (files[e.from].path.endsWith(".msg")) [a, b] = [b, a];
    if (a !== b) deps.get(a)!.add(b);
  }
  const ordered: number[][] = [],
    dependents = new Map<number[], number[][]>();
  for (const [g, needs] of deps)
    for (const d of needs) {
      if (!dependents.has(d)) dependents.set(d, []);
      dependents.get(d)!.push(g);
    }
  const queue = groups.filter((g) => !deps.get(g)!.size),
    seen = new Set<number[]>();
  let start = 0,
    next = 0;
  while (seen.size < groups.length) {
    while (seen.has(groups[next])) next++;
    const g = queue[start] ?? groups[next];
    if (queue[start]) start++;
    if (seen.has(g)) continue;
    seen.add(g);
    ordered.push(g);
    for (const other of dependents.get(g) ?? []) {
      const d = deps.get(other)!;
      d.delete(g);
      if (!d.size) queue.push(other);
    }
  }
  return ordered;
}
export function plan(review: Review, groups: number[][], links: Link[][]) {
  const { base, head, files, modules } = review;
  const roots = Object.keys(modules)
    .filter((p) => modules[p].base !== modules[p].head)
    .sort((a, b) => a.length - b.length)
    .filter((p, _, paths) => !paths.some((q) => p.startsWith(q + "/")));
  const layers = groups.map((ids) => {
    const anchor = ids.reduce((a, b) =>
      links[b].length > links[a].length ? b : a,
    );
    const members = new Set(ids);
    const evidence = ids.map((i) => ({
      path: files[i].path,
      status: files[i].status,
      stats: files[i].stats,
      signals: files[i].signals,
      topics: files[i].topics,
      related: links[i].slice(0, 20).map((e) => ({
        label: e.label,
        path: files[e.from === i ? e.to : e.from].path,
        withinGroup: members.has(e.from === i ? e.to : e.from),
      })),
    }));
    return {
      title:
        files[anchor].status +
        " " +
        files[anchor].path +
        (ids.length > 1 ? " and related files" : ""),
      paths: evidence
        .map((f) => f.path)
        .filter((p) => !roots.some((q) => p.startsWith(q + "/"))),
      evidence,
    };
  });
  for (const path of roots) {
    const affected = layers.filter((l) =>
      l.evidence.some((f) => f.path.startsWith(path + "/")),
    );
    const evidence = affected.flatMap((l) =>
      l.evidence.filter((f) => f.path.startsWith(path + "/")),
    );
    for (const l of affected)
      l.evidence = l.evidence.filter((f) => !f.path.startsWith(path + "/"));
    layers.push({ title: "Update submodule " + path, paths: [path], evidence });
  }
  return { base, head, layers: layers.filter((l) => l.paths.length) };
}

// Review questions can overlap. They never assign ownership of a Git path.
export type ReviewQuestion = {
  title: string;
  check: string;
  items: { id: number; line: number }[];
};
export function readProposal(raw: string, review: Review): ReviewQuestion[] {
  const data = JSON.parse(raw);
  if (data?.base !== review.base || data?.head !== review.head)
    throw Error("Proposal belongs to a different revision.");
  if (!Array.isArray(data.groups) || !data.groups.length)
    throw Error("Expected review groups.");
  const paths = new Map(review.files.map((f, i) => [f.path, i]));
  const seen = new Set<number>();
  const result: ReviewQuestion[] = data.groups.map(
    (g: {
      title: string;
      check: string;
      items: { path: string; line?: number }[];
    }) => {
      if (
        typeof g.title !== "string" ||
        !g.title.trim() ||
        typeof g.check !== "string" ||
        !Array.isArray(g.items) ||
        !g.items.length
      )
        throw Error("Invalid question or empty group.");
      const items = g.items.map(({ path, line = 0 }) => {
        const id = paths.get(path);
        if (id === undefined || !Number.isSafeInteger(line) || line < 0)
          throw Error("Unknown path or invalid line: " + path);
        seen.add(id);
        return { id, line };
      });
      return { title: g.title, check: g.check, items };
    },
  );
  const remaining = review.files.flatMap((f, id) =>
    f.stats && !seen.has(id) ? [{ id, line: 0 }] : [],
  );
  if (remaining.length)
    result.push({
      title: "Other changed files",
      check:
        "Outside the proposal. Line references do not imply full file coverage.",
      items: remaining,
    });
  return result;
}

// Combine adjacent dependency-ordered batches. Never split a pair just to hit a limit.
export function compactGroups(groups: number[][], commits: number) {
  const limit = Math.max(1, Math.min(8, commits));
  if (groups.length <= limit) return groups;
  const result: number[][] = [];
  let remaining = groups.reduce((n, g) => n + g.length, 0),
    current: number[] = [];
  for (const group of groups) {
    const slots = limit - result.length;
    if (
      slots > 1 &&
      current.length &&
      current.length + group.length / 2 >= remaining / slots
    ) {
      result.push(current);
      remaining -= current.length;
      current = [];
    }
    current.push(...group);
  }
  if (current.length) result.push(current);
  return result;
}
