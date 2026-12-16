import { clusterLayout, connections, projection, type Branch } from "./graph";
import { summarize } from "./visual";
import type { FileInfo, index } from "./model";

export type Input = {
  members: number[];
  files: FileInfo[];
  links: ReturnType<typeof index>;
};
export const threshold = (b: Branch) =>
  Math.min(0.5, 390 / Math.min(b.width, b.height * 2));

export function buildScene({ members, files, links }: Input) {
  const { width, height, points, blocks, cellW, cellH } = clusterLayout(
    members,
    links,
    files,
  );
  const routes = connections(new Set(members), links);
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
    const { edges } = projection(nodes, routes);
    return {
      level,
      nodes: nodes.map((n) => ids.get(n)!),
      edges: edges.map(({ a, b, count, label }) => ({
        a: ids.get(a)!,
        b: ids.get(b)!,
        count,
        label,
      })),
    };
  }
  return { layout, project };
}
export type Layout = ReturnType<typeof buildScene>["layout"];
export type Partition = ReturnType<ReturnType<typeof buildScene>["project"]>;
