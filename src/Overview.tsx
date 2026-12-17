import { Flag, useGuide, best } from "./LogicGuide";
import { useCamera } from "./camera";
import { createContext, useContext, useMemo, useEffect, useRef } from "react";
import { useGraphHover } from "./useGraphHover";
import { useStore, ReactFlow, useReactFlow, Background } from "@xyflow/react";
import { Network, Maximize, Plus, Minus, ArrowUpRight } from "lucide-react";
import dagre from "dagre";
import { FileInfo, index, basename } from "./model";
import { clusters, connections, refCode } from "./graph";

export function Delta({ file }: { file: FileInfo }) {
  if (!file.stats) return null;
  const [a, d] = file.stats.map(Number);
  if (!Number.isFinite(a + d)) return <small>Binary</small>;
  return (
    <span className="delta">
      <span className="meter">
        {Array.from({ length: 18 }, (_, i) => {
          const length = Math.min(18, Math.ceil(Math.log2(1 + a + d) * 2.5));
          const split = d
            ? Math.min(length - 1, Math.round((length * a) / (a + d)))
            : length;
          return (
            <span
              key={i}
              style={{
                background:
                  i >= length ? "#344152" : i < split ? "#56d9ad" : "#f18390",
              }}
            />
          );
        })}
      </span>
      <em>+{a}</em>
      <i>−{d}</i>
    </span>
  );
}

type Props = {
  files: FileInfo[];
  changes: number[];
  links: ReturnType<typeof index>;
  select: number;
  hover: number | null;
  setHover: (i: number | null, el?: Element) => void;
  choose: (i: number) => void;
  local: (i: number) => void;
  explore: (members: number[], number: number, initial: number) => void;
  done: number[];
};

function Diagram({
  group,
  links,
  files,
  active,
  choose,
  setHover,
}: Pick<Props, "links" | "files" | "choose" | "setHover"> & {
  group: number[];
  active: number;
}) {
  const drawing = useMemo(() => {
    if (group.length > 32) return null;
    const graph = new dagre.graphlib.Graph()
      .setGraph({
        rankdir: "LR",
        nodesep: 20,
        ranksep: 40,
        marginx: 5,
        marginy: 5,
      })
      .setDefaultEdgeLabel(() => ({}));
    group.forEach((i) => graph.setNode(String(i), { width: 38, height: 24 }));
    const edges = connections(new Set(group), links);
    for (const e of edges) graph.setEdge(String(e.from), String(e.to));
    dagre.layout(graph);
    return { graph, edges };
  }, [group, links]);
  if (!drawing)
    return (
      <div
        className="matrix"
        style={{
          gridTemplateColumns:
            "repeat(" + Math.ceil(Math.sqrt(group.length * 4)) + ",1fr)",
        }}
      >
        {group.map((i) => (
          <button
            key={i}
            title={files[i].path}
            onClick={() => choose(i)}
            className={files[i].status + (active === i ? " lit" : "")}
          >
            <u />
          </button>
        ))}
      </div>
    );
  const { graph, edges } = drawing;
  return (
    <svg
      className="diagram"
      viewBox={"0 0 " + graph.graph().width + " " + graph.graph().height}
    >
      {edges.map(({ from, to }) => (
        <polyline
          key={from + "-" + to}
          fill="none"
          stroke={active === from || active === to ? "#65ddbf" : "#67809d"}
          strokeWidth="2"
          points={graph
            .edge(String(from), String(to))
            .points.map((p) => p.x + "," + p.y)
            .join(" ")}
        />
      ))}
      {group.map((i) => {
        const { x, y } = graph.node(String(i));
        return (
          <g
            key={i}
            transform={"translate(" + x + " " + y + ")"}
            onMouseEnter={(e) => setHover(i, e.currentTarget)}
            onMouseLeave={() => setHover(null)}
            onClick={() => choose(i)}
          >
            <title>{files[i].path}</title>
            <rect
              x="-19"
              y="-12"
              width="38"
              height="24"
              rx="6"
              fill={i === active ? "#18534c" : "#233751"}
              stroke={i === active ? "#6eedca" : "#5778a1"}
            />
            <text textAnchor="middle" y="4" fill="white" fontSize="12">
              {refCode(i)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const State = createContext<Props | null>(null);
function Island({
  group,
  k,
  loose,
}: {
  group: number[];
  k: number;
  loose: boolean;
}) {
  const {
    files,
    links,
    select,
    hover,
    choose,
    setHover,
    done,
    local,
    explore,
  } = useContext(State)!;
  const active = hover ?? select;
  const guide = useGuide();
  const hit = best(group.map((i) => guide?.marks.get(files[i])));
  const anchor =
    hit?.edit.file ??
    group.reduce((a, b) => (links[b].length > links[a].length ? b : a));
  const name = loose
    ? "Unlinked files"
    : basename(files[anchor]).replace(/\.[^.]+$/, "");
  const reviewed = group.filter((i) => done.includes(i)).length;
  const totals = group.reduce(
    (counts, i) => counts.map((n, j) => n + (Number(files[i].stats?.[j]) || 0)),
    [0, 0],
  );
  return (
    <div
      style={{
        height: loose && group.length <= 4 ? 112 + group.length * 32 : 306,
      }}
      className={"island nopan nodrag " + (group.includes(active) ? "lit" : "")}
    >
      <div
        className="islandTitle"
        title={name + " · " + reviewed + " of " + group.length + " reviewed"}
      >
        <Flag hit={hit} />
        <b>{loose ? name : k + 1 + " · " + name}</b>
        <span>
          {group.length} {group.length === 1 ? "file" : "files"}
        </span>
        <div className="grow" />
        <em>+{totals[0]}</em>
        <i>−{totals[1]}</i>
      </div>
      <progress
        style={{ width: "100%", height: 4, flexShrink: 0 }}
        value={reviewed}
        max={group.length}
      />
      {!loose && (
        <Diagram {...{ files, links, group, active, choose, setHover }} />
      )}
      <div className="islandFiles nowheel">
        {group.map((i) => (
          <div
            key={i}
            data-file={i}
            className={
              "islandRow " + files[i].status + (active === i ? " lit" : "")
            }
            onMouseEnter={(e) => setHover(i, e.currentTarget)}
            onMouseLeave={() => setHover(null)}
          >
            <button onClick={() => choose(i)} title={files[i].path}>
              <span className="refCode">{refCode(i)}</span>
              <span className="grow">
                {basename(files[i])}
                {done.includes(i) ? " ✓" : ""}
              </span>
              <Delta file={files[i]} />
            </button>
            <button title={"Explore " + files[i].path} onClick={() => local(i)}>
              <ArrowUpRight />
            </button>
          </div>
        ))}
      </div>
      <button
        className="explore"
        onClick={() => {
          const initial = group.includes(select) ? select : anchor;
          if (loose) local(initial);
          else explore(group, k + 1, initial);
        }}
      >
        Explore {loose ? "file" : "cluster"} <ArrowUpRight />
      </button>
    </div>
  );
}
function OverviewZoom() {
  const percent = useStore((s) => Math.round(s.transform[2] * 100));
  return <>{percent}%</>;
}
export function Overview(props: Props) {
  const { changes, links, select, local } = props;
  const flow = useReactFlow();
  const camera = useCamera();
  const pointer = useGraphHover(props.setHover);
  const { groups, isolated } = useMemo(
    () => clusters(changes, links),
    [changes, links],
  );
  const sections = useMemo(
    () => (isolated.length ? [...groups, isolated] : groups),
    [groups, isolated],
  );
  const small = isolated.length > 0 && isolated.length <= 4;
  const compact = groups.length === 1 && small;
  const cols = compact
    ? 1
    : Math.max(1, Math.ceil(Math.sqrt(sections.length * 0.8)));

  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = container.current?.querySelector<HTMLElement>(
      '[data-file="' + select + '"]',
    );
    if (row && row.parentElement)
      row.parentElement.scrollTop =
        row.offsetTop - row.parentElement.offsetTop - 45;
  }, [select]);
  const nodes = useMemo(
    () =>
      sections.map((group, k) => ({
        id: String(k),
        position: { x: (k % cols) * 356, y: Math.floor(k / cols) * 332 },
        width: 330,
        height: small && group === isolated ? 112 + group.length * 32 : 306,
        data: {
          label: <Island group={group} k={k} loose={group === isolated} />,
        },
      })),
    [sections, cols, isolated, small],
  );
  const fit = () =>
    flow.fitView({ padding: 0.1, maxZoom: 1.15, duration: 350 });
  return (
    <section>
      <header className="graphBar">
        <Network />
        <button className="mode" aria-pressed="true">
          Overview
        </button>
        <button className="mode" onClick={() => local(select)}>
          Focus
        </button>
        <div className="grow" />
        {changes.length} files
      </header>
      <div className="canvas overview" ref={container}>
        <State.Provider value={{ ...props, setHover: pointer.hover }}>
          <ReactFlow
            nodes={nodes}
            edges={[]}
            defaultViewport={camera.initial}
            fitView={!camera.initial}
            onMove={(_, v) => camera.save(v)}
            fitViewOptions={{ padding: 0.1, maxZoom: 1.15 }}
            minZoom={0.02}
            maxZoom={2.5}
            nodesDraggable={false}
            nodesConnectable={false}
            onMoveStart={pointer.onMoveStart}
            onMoveEnd={pointer.onMoveEnd}
          >
            <Background />
          </ReactFlow>
        </State.Provider>
        <div className="legend">
          {groups.length} connected{" "}
          {groups.length === 1 ? "cluster" : "clusters"} · {isolated.length}{" "}
          unlinked
        </div>
        <div className="tools">
          <button
            title="Zoom out"
            onClick={() => flow.zoomOut({ duration: 200 })}
          >
            <Minus />
          </button>
          <OverviewZoom />
          <button
            title="Zoom in"
            onClick={() => flow.zoomIn({ duration: 200 })}
          >
            <Plus />
          </button>
          <button title="Fit overview" onClick={fit}>
            <Maximize />
          </button>
        </div>
      </div>
    </section>
  );
}
