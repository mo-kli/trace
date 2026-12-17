import dagre from "dagre";
import { clusterLayout, connections, projection, type Branch } from "./graph";
import { summarize } from "./visual";
import type { FileInfo, index } from "./model";

export type Input = {
  compact?: boolean;
  behavior?: boolean;
  members: number[];
  files: FileInfo[];
  links: ReturnType<typeof index>;
};
export const threshold = (b: Branch) =>
  Math.min(0.5, 390 / Math.min(b.width, b.height * 2));

function compactLayout(members: number[], links: Input["links"]) {
  const order = [...members].sort(
    (a, b) =>
      Number(links[b].some((e) => e.from === b)) -
      Number(links[a].some((e) => e.from === a)),
  );
  const split = Math.ceil(order.length / 2),
    cellW = 264,
    cellH = 164;
  const points = new Map<number, { x: number; y: number }>();
  const blocks = order.map((hub, i) => {
    const x = (i < split ? 0.5 : 1.5) * cellW,
      y =
        ((i % split) + 0.5 + (i >= split && order.length % 2 ? 0.5 : 0)) *
        cellH;
    points.set(hub, { x, y });
    return {
      hub,
      files: [hub],
      children: [],
      x,
      y,
      width: cellW,
      height: cellH,
      degree: links[hub].length,
    };
  });
  return {
    blocks,
    points,
    cellW,
    cellH,
    width: cellW * Math.min(2, order.length),
    height: cellH * split,
  };
}
// Keep small call graphs legible by routing long edges around intermediate nodes.
function directed(members: number[], routes: ReturnType<typeof connections>) {
  const graph = new dagre.graphlib.Graph().setGraph({
    rankdir: "TB",
    ranksep: 67,
    nodesep: 38,
    marginx: 15,
    marginy: 20,
  });
  for (const i of members)
    graph.setNode(String(i), { width: 226, height: 134 });
  for (const r of routes)
    graph.setEdge(String(r.from), String(r.to), {
      width: 126,
      height: 22,
      labelpos: "c",
    });
  dagre.layout(graph);
  const points = new Map<number, { x: number; y: number }>();
  const blocks = members.map((hub) => {
    const { x, y } = graph.node(String(hub));
    points.set(hub, { x, y });
    return {
      hub,
      files: [hub],
      children: [],
      x,
      y,
      width: 226,
      height: 134,
      degree: 0,
    };
  });
  return {
    blocks,
    points,
    graph,
    width: graph.graph().width!,
    height: graph.graph().height!,
    cellW: 280,
    cellH: 180,
  };
}
export function buildScene({
  members,
  files,
  links,
  compact,
  behavior,
}: Input) {
  const routes = connections(new Set(members), links);
  const small =
    behavior && members.length <= 12 && routes.length > 0 && routes.length <= 18
      ? directed(members, routes)
      : null;
  const { width, height, points, blocks, cellW, cellH } =
    small ??
    (compact && members.length <= 8
      ? compactLayout(members, links)
      : clusterLayout(members, links, files));
  const cuts = new Set([0]);
  const stats = new Map<Branch, ReturnType<typeof summarize>>();
  function visit(b: Branch) {
    stats.set(b, summarize(files, b.files));
    if (!b.children.length) return;
    cuts.add(threshold(b));
    b.children.forEach(visit);
  }
  blocks.forEach(visit);
  const layout = {
    width,
    height,
    points,
    blocks,
    cellW,
    cellH,
    stats,
    branches: [...stats.keys()],
    levels: [...cuts].sort((a, b) => b - a),
    aggregate: summarize(files, members),
  };
  // Send branch objects only once. Subsequent partitions reference them by index.
  const ids = new Map(layout.branches.map((b, i) => [b, i]));
  function project(level: number) {
    const nodes: Branch[] = [];
    function collect(b: Branch, root = false) {
      if (
        b.children.length &&
        ((root && blocks.length === 1) || level >= threshold(b))
      )
        b.children.forEach((c) => collect(c));
      else nodes.push(b);
    }
    blocks.forEach((b) => collect(b, true));
    function projectLinks(exclude?: string) {
      const filtered = exclude
        ? routes.flatMap((r) => {
            const labels = r.labels
              .filter((l) => !l.startsWith(exclude))
              .map((l) => l.replace(/^[+−] /, ""));
            return labels.length ? [{ ...r, labels }] : [];
          })
        : routes;
      return projection(nodes, filtered).edges.map(
        ({ a, b, count, label }) => ({
          route: small?.graph.edge(String(a.hub), String(b.hub)),
          a: ids.get(a)!,
          b: ids.get(b)!,
          count,
          label,
        }),
      );
    }
    return {
      level,
      nodes: nodes.map((n) => ids.get(n)!),
      edges: projectLinks(),
      prior: behavior ? projectLinks("+ ") : undefined,
      next: behavior ? projectLinks("− ") : undefined,
    };
  }
  return { layout, project };
}
export type Layout = ReturnType<typeof buildScene>["layout"];
export type Partition = ReturnType<ReturnType<typeof buildScene>["project"]>;
