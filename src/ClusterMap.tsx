import { useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, useReactFlow, ViewportPortal } from "@xyflow/react";
import { Maximize, Plus, Minus, Network } from "lucide-react";
import { clusterLayout, connections, type Branch, projection } from "./graph";
import { FileInfo, index, basename } from "./model";

export type Cluster = { members: number[]; number: number };
type Props = {
  cluster: Cluster;
  files: FileInfo[];
  links: ReturnType<typeof index>;
  select: number;
  hover: number | null;
  setHover: (i: number | null) => void;
  choose: (i: number, line?: number) => void;
  card: (
    i: number,
    z: number,
    open: (id: number, line?: number) => void,
  ) => React.ReactNode;
  focus: (i: number) => void;
  overview: () => void;
};

export function ClusterMap({
  cluster,
  files,
  links,
  select,
  hover,
  setHover,
  choose,
  card,
  focus,
  overview,
}: Props) {
  const flow = useReactFlow();
  const [zoom, setZoom] = useState(0.01);
  const [pinned, pin] = useState(false);
  const prev = useRef(select);
  const { members } = cluster;
  const layout = useMemo(
    () => clusterLayout(members, links, files),
    [members, links, files],
  );
  const routes = useMemo(
    () => connections(new Set(members), links),
    [members, links],
  );
  const fit = (duration = 300) =>
    flow.fitBounds(
      { x: 0, y: 0, width: layout.width, height: layout.height },
      { padding: 0.06, duration },
    );
  function locate(i: number, z = 1) {
    const p = layout.points.get(i);
    if (p) flow.setCenter(p.x, p.y, { zoom: z, duration: 320 });
  }
  useEffect(() => {
    if (prev.current !== select) {
      pin(true);
      locate(select);
    }
    prev.current = select;
  }, [select]);
  const threshold = (b: Branch) =>
    Math.min(0.5, 390 / Math.min(b.width, b.height * 2));
  const { nodes, owners, edges } = useMemo(() => {
    const nodes: Branch[] = [];
    function visit(b: Branch, root = false) {
      if (!b.children.length) {
        nodes.push(b);
        return;
      }
      const split =
        (root && layout.blocks.length === 1) || zoom >= threshold(b);
      if (split) b.children.forEach((c) => visit(c));
      else nodes.push(b);
    }
    layout.blocks.forEach((b) => visit(b, true));
    return { nodes, ...projection(nodes, routes) };
  }, [layout, routes, zoom]);
  const active = owners.get(hover ?? (pinned ? select : -1));
  const scale = (b: Branch) =>
    zoom >= 0.53
      ? 1
      : layout.blocks.some((root) => root === b)
        ? Math.min(layout.cellW / 280, layout.cellH / 180, 0.65 / zoom)
        : Math.min(b.width / 270, b.height / 155, 0.65 / zoom);
  const highlighted = new Set<Branch>();
  const wires = edges.map(({ a, b, count, label }) => {
    const near = a === active || b === active;
    if (near) highlighted.add(a === active ? b : a);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const vertical = Math.abs(dy) > 0.45 * Math.abs(dx);
    const side = Math.sign(vertical ? dy : dx);
    const x = a.x + (vertical ? 0 : side * 113 * scale(a)),
      y = a.y + (vertical ? side * 67 * scale(a) : 0);
    const u = b.x - (vertical ? 0 : side * 113 * scale(b)),
      v = b.y - (vertical ? side * 67 * scale(b) : 0);
    const mx = (x + u) / 2,
      my = (y + v) / 2;
    const path = vertical
      ? `M${x} ${y} C${x} ${my} ${u} ${my} ${u} ${v}`
      : `M${x} ${y} C${mx} ${y} ${mx} ${v} ${u} ${v}`;
    const caption =
      count > 1 ? String(count) : near && zoom > 0.48 ? label.slice(0, 22) : "";
    return (
      <g key={a.hub + "-" + b.hub} opacity={near ? 1 : active ? 0.2 : 0.8}>
        <path
          d={path}
          fill="none"
          stroke={near ? "#62dcb7" : "#7597bb"}
          strokeWidth={
            (near ? 2.3 : 1.2 + Math.min(1.5, Math.log2(count) * 0.35)) / zoom
          }
          markerEnd="url(#arrow)"
        />
        {caption &&
          (near || (count > 1 && edges.length < 75) || edges.length < 25) && (
            <text
              x={(x + u) / 2}
              y={(y + v) / 2}
              textAnchor="middle"
              fill="#d2e6ff"
              stroke="#101822"
              strokeWidth={5 / zoom}
              paintOrder="stroke"
              fontSize={11 / zoom}
            >
              {caption}
            </text>
          )}
      </g>
    );
  });
  return (
    <section>
      <header className="graphBar">
        <Network />
        <button className="mode" onClick={overview}>
          Overview
        </button>
        <b>
          Cluster {cluster.number} · {members.length} files
        </b>
        <div className="grow" />
        <button className="mode" onClick={() => fit()}>
          Fit cluster
        </button>
        <button className="mode" onClick={() => locate(select)}>
          Locate file
        </button>
        <button
          className="mode"
          title="Isolate up to 12 nearby files"
          onClick={() => focus(select)}
        >
          Focus
        </button>
      </header>
      <div className="canvas clusterMap">
        <ReactFlow
          nodes={[]}
          edges={[]}
          onInit={() => fit(0)}
          minZoom={0.001}
          maxZoom={2.2}
          onMove={(_, v) => setZoom(v.zoom)}
          zoomOnDoubleClick={false}
        >
          <ViewportPortal>
            <div
              className="atlas"
              style={{ width: layout.width, height: layout.height }}
            >
              <svg className="wires">
                <defs>
                  <marker
                    id="arrow"
                    markerWidth="6"
                    markerHeight="6"
                    refX="6"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0 0 L6 3 L0 6Z" fill="#95badc" />
                  </marker>
                </defs>
                {wires}
              </svg>
              {nodes.map((b) => {
                const i = b.hub,
                  f = files[i],
                  group = b.files.length > 1;
                const [add, del] = b.files.reduce(
                  ([a, d], j) => [
                    a + (Number(files[j].stats?.[0]) || 0),
                    d + (Number(files[j].stats?.[1]) || 0),
                  ],
                  [0, 0],
                );
                function show(id: number, line?: number) {
                  pin(true);
                  prev.current = id;
                  choose(id, line);
                }
                const open = () =>
                  group
                    ? flow.setCenter(b.x, b.y, {
                        zoom: Math.min(
                          1,
                          Math.max(threshold(b) * 1.25, zoom * 1.35),
                        ),
                        duration: 360,
                      })
                    : show(i);
                return (
                  <div
                    key={i + "-" + b.files.length}
                    data-size={b.files.length}
                    className={
                      "branch nopan " +
                      (active === b
                        ? "lit"
                        : highlighted.has(b)
                          ? "linked"
                          : "")
                    }
                    style={{
                      left: b.x,
                      top: b.y,
                      transform: "translate(-50%,-50%) scale(" + scale(b) + ")",
                    }}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                    onClick={open}
                    onDoubleClick={() =>
                      !group && locate(i, zoom > 1.17 ? 1.8 : 1.35)
                    }
                  >
                    {group || zoom < 0.53 ? (
                      <button
                        className={"summary " + (group ? "bundle" : "")}
                        title={f.path}
                      >
                        <strong>{basename(f)}</strong>
                        <span>
                          {group
                            ? b.files.length + " files"
                            : f.path.split("/").slice(-2, -1)[0] || f.status}
                        </span>
                        <small>
                          <em>+{add}</em> <i>−{del}</i>
                        </small>
                      </button>
                    ) : (
                      card(i, zoom, show)
                    )}
                  </div>
                );
              })}
            </div>
          </ViewportPortal>
        </ReactFlow>
        <div className="legend">
          {nodes.length} nodes · {members.length} files · Zoom for detail
        </div>
        <div className="tools">
          <button title="Zoom out" onClick={() => flow.zoomOut()}>
            <Minus />
          </button>
          {Math.round(zoom * 100)}%
          <button title="Zoom in" onClick={() => flow.zoomIn()}>
            <Plus />
          </button>
          <button title="Fit cluster" onClick={() => fit()}>
            <Maximize />
          </button>
        </div>
      </div>
    </section>
  );
}
