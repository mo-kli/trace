import { useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
} from "@xyflow/react";
import dagre from "dagre";
import { Box, ChevronRight, FileCode2 } from "lucide-react";
import { declarations, evidence, project, type Pair } from "./components";
import type { FileInfo } from "./model";
import type { Link } from "./architecture";
import "./component.css";
export type Props = {
  files: FileInfo[];
  before: Link[][];
  links: Link[][];
  hidden: Set<number>;
  select: number;
  open: (i: number, l?: number) => void;
};
function hue(p: Pair) {
  return p.added && p.removed
    ? "#ffc072"
    : p.added
      ? "#59e2bf"
      : p.removed
        ? "#ff8b95"
        : "#66809e";
}
function delta(p: Pair) {
  return (
    [p.added ? "+" + p.added : "", p.removed ? "−" + p.removed : ""]
      .filter(Boolean)
      .join(" ") || String(p.items.length)
  );
}
export function ComponentView({
  files,
  before,
  links,
  hidden,
  select,
  open,
}: Props) {
  const { ids, rows } = useMemo(
    () => evidence(files, before, links, hidden),
    [files, before, links, hidden],
  );
  const [trail, drill] = useState<{ name: string; ids: number[] }[]>([]);
  const [query, search] = useState(""),
    [context, toggle] = useState(true);
  const [choice, pick] = useState(""),
    [limit, more] = useState(40);
  function choose(key: string) {
    pick(key);
    more(40);
  }
  const scene = useMemo(
    () => project(files, trail.at(-1)?.ids ?? ids, rows),
    [files, trail, ids, rows],
  );
  const { areas, pairs } = scene;
  const pair = pairs.get(choice);
  const initial = areas.findIndex((a) => a.ids.includes(select));
  const selected =
    choice && !pair
      ? Number(choice)
      : initial >= 0
        ? initial
        : Math.max(
            0,
            areas.findIndex((a) => a.changed.length),
          );
  const area = areas[selected] ?? areas[0];
  const matches = (i: number) =>
    files[i].path.toLowerCase().includes(query.toLowerCase());
  const ranked = useMemo(
    () =>
      [...pairs.entries()]
        .filter(([, p]) => p.from !== p.to)
        .sort(
          ([, a], [, b]) =>
            b.added + b.removed - a.added - a.removed ||
            b.items.length - a.items.length,
        ),
    [pairs],
  );
  const geometry = useMemo(() => {
    const g = new dagre.graphlib.Graph()
      .setGraph({ rankdir: "TB", ranksep: 74, nodesep: 26 })
      .setDefaultEdgeLabel(() => ({}));
    const linked = new Set<number>();
    for (const [, p] of ranked.slice(0, 24)) {
      for (const i of [p.from, p.to]) {
        linked.add(i);
        g.setNode(String(i), { width: 218, height: 114 });
      }
      g.setEdge(String(p.from), String(p.to));
    }
    if (linked.size) dagre.layout(g);
    const beside =
        linked.size > 0 && (g.graph().height ?? 0) > (g.graph().width ?? 0),
      loose = areas.length - linked.size,
      cols = Math.ceil(Math.sqrt(loose));
    let pos = 0;
    return areas.map((_, i) => {
      if (linked.has(i)) {
        const n = g.node(String(i));
        return { x: n.x - 109, y: n.y - 57 };
      }
      const n = pos++;
      return {
        x: (beside ? (g.graph().width ?? 0) + 50 : 0) + (n % cols) * 244,
        y:
          (linked.size && !beside ? (g.graph().height ?? 0) + 60 : 0) +
          Math.floor(n / cols) * 142,
      };
    });
  }, [areas, ranked]);
  const nodes = areas.map((a, i) => {
    const internal = pairs.get(i + "-" + i);
    const active = pair ? pair.from === i || pair.to === i : a === area;
    return {
      id: String(i),
      position: geometry[i],
      width: 218,
      height: 114,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      style: { opacity: a.ids.some(matches) ? 1 : 0.22 },
      data: {
        label: (
          <div
            className={"componentCard " + (active ? "chosenArea" : "")}
            title={a.name}
          >
            <div>
              <Box />
              {a.changed.length
                ? a.changed.length + " changed"
                : "Context"} · {a.ids.length}{" "}
              {a.ids.length === 1 ? "file" : "files"}
            </div>
            <strong>{a.name}</strong>
            <div>
              <em>+{a.plus}</em>
              <i>−{a.minus}</i>
              <span>{a.api} declarations</span>
            </div>
            <small>
              {internal
                ? internal.items.length + " internal links"
                : a.ids.length > 1
                  ? "Explore members"
                  : "Open file details"}
            </small>
          </div>
        ),
      },
    };
  });
  const edges = ranked.flatMap(([key, p], rank) => {
    if (rank >= 24 && p !== pair) return [];
    if (p.from === p.to || (!context && !p.added && !p.removed)) return [];
    const color = hue(p);
    const active = pair ? p === pair : p.from === selected || p.to === selected;
    return [
      {
        id: key,
        source: String(p.from),
        target: String(p.to),
        label: delta(p),
        labelStyle: { fill: color, fontWeight: 700 },
        labelBgStyle: { fill: "#172332" },
        style: {
          stroke: color,
          strokeWidth: 1.2 + Math.min(4, Math.log2(p.items.length)),
          strokeDasharray: p.removed && !p.added ? "6 4" : undefined,
          opacity: active ? 1 : 0.55,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      },
    ];
  });
  const members =
    area?.ids
      .filter(matches)
      .sort((a, b) => Number(!!files[b].stats) - Number(!!files[a].stats)) ??
    [];
  const related = [...pairs.entries()].filter(
    ([, p]) =>
      (context || p.added || p.removed) &&
      (p.from === selected || p.to === selected),
  );
  const list =
    pair?.items
      .filter((e) => context || e.delta !== "=")
      .filter(
        (e) =>
          matches(e.from) ||
          matches(e.to) ||
          e.label.toLowerCase().includes(query.toLowerCase()),
      ) ?? [];
  const total = pair ? list.length : members.length;
  function endpoint(i: number) {
    return (
      <button title={files[i].path} onClick={() => open(i)}>
        {files[i].path}
      </button>
    );
  }
  return (
    <>
      <div className="bar">
        <button
          onClick={() => {
            drill([]);
            choose("");
          }}
        >
          Repository
        </button>
        {trail.map((t, i) => (
          <button
            key={i}
            onClick={() => {
              drill(trail.slice(0, i + 1));
              choose("");
            }}
          >
            › {t.name}
          </button>
        ))}
        <div className="grow" />
        <button aria-pressed={!context} onClick={() => toggle(!context)}>
          Changed links only
        </button>
        <input
          placeholder={pair ? "Filter paths or links" : "Find path"}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="atlasGrid">
        <div className="componentMap">
          <ReactFlow
            key={trail.length}
            nodes={nodes}
            edges={edges}
            fitView
            fitViewOptions={{ padding: 0.12, maxZoom: 1.2 }}
            minZoom={0.05}
            nodesDraggable={false}
            nodesConnectable={false}
            onNodeClick={(_, n) => choose(n.id)}
            onEdgeClick={(_, e) => choose(e.id)}
          >
            <Background gap={22} color="#2b3849" />
            <Controls showInteractive={false} />
          </ReactFlow>
          <div className="componentKey">
            <em>+ Added</em>
            <i>− Removed</i>
            <span>Unchanged</span>
          </div>
        </div>
        <div className="inspectArea" key={choice + trail.length}>
          {pair ? (
            <>
              <button onClick={() => choose(String(pair.from))}>
                ← Component
              </button>
              <h3>
                {areas[pair.from].name} → {areas[pair.to].name}
              </h3>
              <p>{list.length} inferred links</p>
              {list.slice(0, limit).map((e, i) => (
                <div className="apiEntry" key={i}>
                  {endpoint(e.from)}
                  <code
                    style={{
                      color:
                        e.delta === "+"
                          ? "var(--mint)"
                          : e.delta === "−"
                            ? "#ff8b95"
                            : "#9ab1ce",
                    }}
                  >
                    {e.delta} {e.label} →
                  </code>
                  {endpoint(e.to)}
                </div>
              ))}
            </>
          ) : (
            area && (
              <>
                <small>COMPONENT</small>
                <h3>{area.name}</h3>
                {area.ids.length > 1 && (
                  <button
                    className="exploreArea"
                    onClick={() => {
                      drill([...trail, area]);
                      choose("");
                      search("");
                    }}
                  >
                    Explore {area.ids.length} files <ChevronRight />
                  </button>
                )}
                {related.length > 0 && <h4>Connections</h4>}
                {related.map(([key, p]) => (
                  <button
                    className="pairLink"
                    key={key}
                    onClick={() => choose(key)}
                  >
                    <span>
                      {p.from === p.to
                        ? "Internal"
                        : p.from === selected
                          ? "→ " + areas[p.to].name
                          : "← " + areas[p.from].name}
                    </span>
                    <b style={{ color: hue(p) }}>{delta(p)}</b>
                  </button>
                ))}
                <h4>Files & declarations · {members.length}</h4>
                {members.slice(0, limit).map((i) => {
                  const f = files[i];
                  return (
                    <div key={i} className="apiEntry">
                      <button title={f.path} onClick={() => open(i)}>
                        <FileCode2 />
                        {f.path}
                      </button>
                      {f.stats ? (
                        <small>
                          <em>+{f.stats[0]}</em> <i>−{f.stats[1]}</i>　
                          {f.signals?.join(" · ") || f.status}
                        </small>
                      ) : (
                        <small>Unchanged</small>
                      )}
                      {declarations(f).map(({ prior, current }, j) => (
                        <button
                          className="signatureDiff"
                          key={j}
                          onClick={() => open(i, current?.line)}
                        >
                          {prior && (
                            <i>
                              − {prior.signature}{" "}
                              {prior.kind === "Field" && prior.name}
                            </i>
                          )}
                          {current && (
                            <em>
                              + {current.signature}{" "}
                              {current.kind === "Field" && current.name}
                            </em>
                          )}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </>
            )
          )}
          {total > limit && (
            <button onClick={() => more(limit + 40)}>
              Show more · {total - limit}
            </button>
          )}
        </div>
      </div>
      <small>
        {ranked.length > 24 ? "Top 24 connections shown · " : ""}Directory
        boundaries · Numbers on arrows count inferred links. Select a component
        or arrow to inspect changes.
      </small>
    </>
  );
}
