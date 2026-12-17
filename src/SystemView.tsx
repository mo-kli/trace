import { edgeTypes } from "./RoutedEdge";
import { useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
} from "@xyflow/react";
import dagre from "dagre";
import Worker from "./recovery.worker?worker&inline";
import type { Input, Recovery } from "./recovery";
import "./system.css";

type Props = Input & {
  select: number;
  open: (i: number, line?: number) => void;
  detail: (i: number) => void;
};
type Edge = Recovery["edges"][number];
const color = (s: string) =>
  s === "Added"
    ? "#54e6bd"
    : s === "Removed"
      ? "#ff8b9b"
      : s === "Stable"
        ? "#98b2d1"
        : "#ffcb78";
export function SystemView(props: Props) {
  const { files, links, before, hidden } = props;
  const [result, set] = useState<Recovery | null>();
  useEffect(() => {
    const worker = new Worker();
    worker.onmessage = (e) => set(e.data);
    worker.onerror = () => set(null);
    // Only import/include associations are needed to resolve cross-file calls.
    const imports = (graph: Input["links"]) =>
      graph.map((list, i) =>
        list.filter(
          (e) =>
            e.from === i &&
            /^(imports|test import|includes|header)/.test(e.label),
        ),
      );
    worker.postMessage({
      files: files.map(({ path, status, symbols, before, calls, prior }) => ({
        path,
        status,
        symbols,
        before,
        calls,
        prior: prior && { calls: prior.calls },
      })),
      links: imports(links),
      before: imports(before),
      hidden,
    });
    return () => worker.terminate();
  }, [files, links, before, hidden]);
  return result ? (
    <SystemGraph {...props} result={result} />
  ) : (
    <p>
      {result === null
        ? "Recovery failed. Try Map for file links."
        : "Comparing calls, class members and value transfers…"}
    </p>
  );
}
function prepare({ nodes, edges }: Recovery, select: number) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const near = new Map(nodes.map((n) => [n.id, [] as Edge[]]));
  for (const e of edges) {
    near.get(e.from)!.push(e);
    near.get(e.to)!.push(e);
  }
  const score = new Map(
    nodes.map((n) => {
      const links = near.get(n.id)!;
      const delta = links.filter((e) => e.delta !== "Stable").length;
      return [
        n.id,
        (n.delta !== "Stable" ? 20 : 0) +
          (delta ? 14 : 0) +
          Math.min(delta, 5) +
          (n.role === "Orchestrator" ? 9 : 0) +
          (n.file === select ? 2 : 0) +
          Math.min(links.filter((e) => e.from === n.id).length, 5),
      ];
    }),
  );
  const ranked = nodes
    .filter(
      (n) =>
        n.delta !== "Stable" ||
        near.get(n.id)!.some((e) => e.delta !== "Stable"),
    )
    .sort((a, b) => score.get(b.id)! - score.get(a.id)!);
  const ordered = nodes;
  for (const links of near.values())
    links.sort(
      (a, b) => Number(a.delta === "Stable") - Number(b.delta === "Stable"),
    );
  return { byId, near, ranked, ordered };
}
function layout(data: ReturnType<typeof prepare>, root: string) {
  const backbone = new Set<string>();
  const crowded = data.near.get(root)!.length > 12;
  const seen = new Set([root]),
    queue = [root],
    pairs = new Map<string, Edge[]>();
  for (let i = 0; i < queue.length; i++) {
    const links = data.near.get(queue[i])!;
    for (const e of links) {
      const other = e.from === queue[i] ? e.to : e.from;
      if (!seen.has(other)) {
        if (queue.length >= (crowded ? 5 : 12)) continue;
        backbone.add(e.from + "→" + e.to);
        seen.add(other);
        queue.push(other);
      }
      if (e.from !== queue[i]) continue;
      const key = e.from + "→" + e.to;
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key)!.push(e);
    }
  }
  // Include incoming relationships that were first discovered from the target.
  const g = new dagre.graphlib.Graph()
    .setGraph({ rankdir: "TB", ranksep: 60, nodesep: 35 })
    .setDefaultEdgeLabel(() => ({}));
  for (const id of queue) g.setNode(id, { width: 212, height: 90 });
  const groups = [...pairs.entries()]
    .filter(([id]) => !crowded || backbone.has(id))
    .map(([, p]) => p)
    .sort(
      (a, b) =>
        Number(backbone.has(b[0].from + "→" + b[0].to)) -
          Number(backbone.has(a[0].from + "→" + a[0].to)) ||
        Number(b.some((e) => e.delta !== "Stable")) -
          Number(a.some((e) => e.delta !== "Stable")),
    )
    .slice(0, 20);
  for (const [e] of groups)
    g.setEdge(e.from, e.to, { width: 112, height: 19, labelpos: "c" });
  dagre.layout(g);
  return { queue, groups, g, crowded };
}
function SystemGraph({
  result,
  files,
  open,
  detail,
  select,
}: Props & { result: Recovery }) {
  const data = useMemo(() => prepare(result, select), [result, select]);
  const [values, onlyValues] = useState(false);
  const [chosen, pick] = useState(""),
    [focus, center] = useState(""),
    [q, search] = useState(""),
    [phase, compare] = useState("Diff"),
    [limit, more] = useState(40);
  const root = focus || data.ranked[0]?.id || data.ordered[0]?.id;
  const scene = useMemo(
    () => (root ? layout(data, root) : undefined),
    [data, root],
  );
  if (!scene)
    return (
      <p>
        No Python or C++ classes or functions indexed. Use Map for file-level
        changes.
      </p>
    );
  const active = data.byId.get(chosen || root)!;
  const candidates = q
    ? data.ordered.filter(
        (n) =>
          (n.name + " " + files[n.file].path)
            .toLowerCase()
            .includes(q.toLowerCase()) ||
          n.members.some((m) =>
            (m.current ?? m.prior)!.name
              .toLowerCase()
              .includes(q.toLowerCase()),
          ),
      )
    : data.ranked;
  function show(id: string) {
    pick(id);
    center(id);
    more(40);
  }
  function visible(e: Edge) {
    return (
      phase === "Diff" || e.delta !== (phase === "After" ? "Removed" : "Added")
    );
  }
  const edges = scene.groups.flatMap((group) => {
    const live = group.filter(
      (e) => visible(e) && (!values || e.kind === "passes result"),
    );
    if (!live.length) return [];
    const e =
        live.find((x) => x.delta !== "Stable" && x.kind === "calls") ??
        live.find((x) => x.delta !== "Stable") ??
        live.find((x) => x.kind === "calls") ??
        live[0],
      value = e.kind === "passes result";
    const stroke =
      phase === "Diff" && e.delta !== "Stable"
        ? color(e.delta)
        : value
          ? "#c2a0ff"
          : "#87aacc";
    const label =
      (phase === "Diff"
        ? e.delta === "Added"
          ? "+ "
          : e.delta === "Removed"
            ? "− "
            : ""
        : "") +
      (value
        ? "result"
        : e.kind === "constructs"
          ? "creates"
          : (e.target.length > 13 ? e.target.slice(0, 12) + "…" : e.target) +
            "()") +
      (live.length > 1 ? " +" + (live.length - 1) : "");
    return [
      {
        id: e.from + "→" + e.to,
        type: "routed",
        data: scene.g.edge(e.from, e.to),
        source: e.from,
        target: e.to,
        label,
        labelStyle: { fill: stroke, fontSize: 12 },
        labelBgStyle: { fill: "#101925" },
        style: {
          stroke,
          strokeWidth: 2,
          strokeDasharray: value ? "5 4" : undefined,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
      },
    ];
  });
  const nodes = scene.queue.map((id) => {
    const n = data.byId.get(id)!,
      pos = scene.g.node(id);
    const changed = n.members.filter((m) => m.delta !== "Stable");
    const faded =
      phase !== "Diff" && n.delta === (phase === "After" ? "Removed" : "Added");
    return {
      id,
      position: { x: pos.x - 106, y: pos.y - 45 },
      width: 212,
      height: 90,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      style: { opacity: faded ? 0.18 : 1 },
      data: {
        label: (
          <div
            className="systemNode"
            aria-current={id === active.id}
            title={n.name + " · " + files[n.file].path}
          >
            <small>
              {n.role}
              <span style={{ color: color(n.delta) }}>{n.delta}</span>
            </small>
            <strong>{n.name}</strong>
            <small>
              {n.kind === "Class"
                ? changed.length + " of " + n.members.length + " edited"
                : changed[0]?.delta === "Body"
                  ? "Body edited"
                  : changed[0]?.delta === "Signature"
                    ? "Signature edited"
                    : (n.members[0].current ?? n.members[0].prior)!.signature}
            </small>
          </div>
        ),
      },
    };
  });
  const relations = data.near.get(active.id)!.filter(visible);
  const changed = active.members.filter((m) => m.delta !== "Stable");
  const members = changed.length ? changed : active.members;
  return (
    <>
      <div className="bar">
        <input
          aria-label="Find behavior"
          placeholder="Find class, function or path"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            more(40);
          }}
        />
        {["Before", "Diff", "After"].map((v) => (
          <button key={v} aria-pressed={phase === v} onClick={() => compare(v)}>
            {v}
          </button>
        ))}
        <button aria-pressed={values} onClick={() => onlyValues(!values)}>
          Results only
        </button>
        <div className="grow" />
        <small>
          {scene.crowded ? "Sampled · " : ""}
          {scene.queue.length} nodes · {edges.length} arrows in view
        </small>
        <button onClick={() => show(active.id)}>Center on selection</button>
      </div>
      <div className="systemGrid">
        <div className="systemList">
          <small>
            {q ? "Matches" : "Change entry points"} · {candidates.length}
          </small>
          {!candidates.length && (
            <p>No matches. Search indexed symbols or try Map.</p>
          )}
          {candidates.slice(0, limit).map((n) => (
            <button
              key={n.id}
              aria-pressed={active.id === n.id}
              onClick={() => show(n.id)}
              title={files[n.file].path}
            >
              <b>{n.name}</b>
              <small>
                <span style={{ color: color(n.delta) }}>{n.delta}</span> ·{" "}
                {n.role}
              </small>
            </button>
          ))}
          {candidates.length > limit && (
            <button onClick={() => more(limit + 40)}>More</button>
          )}
        </div>
        <div className="componentMap systemCanvas">
          <ReactFlow
            key={root}
            edgeTypes={edgeTypes}
            nodes={nodes}
            edges={edges}
            minZoom={0.05}
            fitView
            fitViewOptions={{ padding: 0.13, maxZoom: 1.15 }}
            nodesDraggable={false}
            nodesConnectable={false}
            onNodeClick={(_, n) => {
              pick(n.id);
              more(40);
            }}
            onNodeDoubleClick={(_, n) => show(n.id)}
            onEdgeClick={(_, e) => pick(e.source)}
          >
            <Background gap={22} color="#2b3849" />
            <Controls showInteractive={false} />
          </ReactFlow>
          {values && !edges.length ? (
            <small className="noEvidence">
              No direct result transfers in this view
            </small>
          ) : (
            !data.near.get(root)!.length && (
              <small className="noEvidence">
                No resolved interactions for this symbol
              </small>
            )
          )}
        </div>
        <div className="systemList evidencePane" key={active.id}>
          <small>{active.role}</small>
          <h3>{active.name}</h3>
          <button onClick={() => open(active.file)}>
            {files[active.file].path} →
          </button>
          <button onClick={() => detail(active.file)}>
            Compare control flow →
          </button>
          <h4>Interactions · {relations.length}</h4>
          {relations.slice(0, limit).map((e, i) => {
            const out = e.from === active.id,
              other = data.byId.get(out ? e.to : e.from)!;
            return (
              <div key={i} className="callProof">
                <button onClick={() => show(other.id)}>
                  <b>
                    {out ? "→ " : "← "}
                    {other.name}
                  </b>
                  <small style={{ color: color(e.delta) }}>
                    {e.delta} · {e.kind}
                  </small>
                </button>
                <button
                  title={files[e.file].path}
                  onClick={() =>
                    open(e.file, e.delta === "Removed" ? undefined : e.line)
                  }
                >
                  <code>
                    {e.caller} → {e.target}
                  </code>
                  <small>
                    {e.delta === "Removed" ? "Base diff" : "Source"} · L{e.line}
                  </small>
                </button>
              </div>
            );
          })}
          <h4>
            {changed.length ? "Edited members" : "Declarations"} ·{" "}
            {members.length}
          </h4>
          {members.slice(0, limit).map(({ prior, current, delta }, i) => (
            <button key={i} onClick={() => open(active.file, current?.line)}>
              <small style={{ color: color(delta) }}>{delta}</small>
              {prior && (!current || delta === "Signature") && (
                <code style={{ color: color("Removed") }}>
                  − {prior.signature}
                </code>
              )}
              {current && <code>{current.signature}</code>}
            </button>
          ))}
          {Math.max(relations.length, members.length) > limit && (
            <button onClick={() => more(limit + 40)}>Show more</button>
          )}
        </div>
      </div>
      <small>
        Static inference · Solid arrows show calls and construction. Dashed
        arrows show a result passed as an argument. Up to 12 nodes and 20 arrows
        per neighborhood. Select a node for evidence.
      </small>
    </>
  );
}
