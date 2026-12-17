import type { Recovery } from "./recovery";
import type { FileInfo } from "./model";
import type { Link } from "./architecture";
export type Component = Recovery["nodes"][number];
export function behavioralGraph(
  result: Recovery,
  files: FileInfo[],
  all: boolean,
  helpers: boolean,
) {
  const changed = new Set(
    result.nodes.filter((n) => n.delta !== "Stable").map((n) => n.id),
  );
  for (const e of result.edges)
    if (e.delta !== "Stable") {
      changed.add(e.from);
      changed.add(e.to);
    }
  const visible = new Set(changed);
  for (const e of result.edges)
    if (changed.has(e.from) || changed.has(e.to)) {
      visible.add(e.from);
      visible.add(e.to);
    }
  const candidates = result.nodes.filter((n) => all || visible.has(n.id));
  const optional = (n: Component) =>
    n.role === "Shared helper" && !changed.has(n.id);
  const nodes = candidates.filter((n) => helpers || !optional(n));
  const ids = new Map(nodes.map((n, i) => [n.id, i]));
  const links: Link[][] = nodes.map(() => []);
  const byFile = new Map<number, number[]>();
  const projected: FileInfo[] = nodes.map((n, i) => {
    if (!byFile.has(n.file)) byFile.set(n.file, []);
    byFile.get(n.file)!.push(i);
    return {
      path: files[n.file].path,
      importance: n.importance * (changed.has(n.id) ? 1 : 0.68),
      symbols: [],
      before: [],
      topics: [],
      calls: [],
      stats: null,
      status: n.delta,
    };
  });
  const evidence = new Map<string, Recovery["edges"]>();
  for (const e of result.edges) {
    const from = ids.get(e.from),
      to = ids.get(e.to);
    if (from === undefined || to === undefined) continue;
    const label =
      (e.delta === "Added" ? "+ " : e.delta === "Removed" ? "− " : "") +
      (e.kind === "passes result"
        ? "result"
        : e.kind === "constructs"
          ? "creates"
          : e.target + "()");
    const key = from + "-" + to;
    if (!evidence.has(key)) evidence.set(key, []);
    evidence.get(key)!.push(e);
    const edge = { from, to, label };
    links[from].push(edge);
    links[to].push(edge);
  }
  const priority = (label: string) =>
    Number(/^[+−]/.test(label)) * 4 +
    (label.endsWith("result") ? 2 : label.endsWith("creates") ? 0 : 1);
  for (const list of evidence.values())
    list.sort(
      (a, b) =>
        Number(b.delta !== "Stable") - Number(a.delta !== "Stable") ||
        Number(b.kind === "passes result") -
          Number(a.kind === "passes result") ||
        Number(a.kind === "constructs") - Number(b.kind === "constructs"),
    );
  for (const list of links)
    list.sort((a, b) => priority(b.label) - priority(a.label));
  return {
    nodes,
    evidence,
    links,
    projected,
    byFile,
    helperCount: candidates.filter(optional).length,
    cluster: { members: nodes.map((_, i) => i), number: 0 },
  };
}
