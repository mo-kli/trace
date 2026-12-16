import { memo, useEffect, useMemo, useRef, useState } from "react";
import { sceneZoom, windowBounds, sameBounds, intersects } from "./viewport";
import { useGraphHover } from "./useGraphHover";
import {
  useStore,
  ReactFlow,
  useReactFlow,
  ViewportPortal,
} from "@xyflow/react";
import { Maximize, Plus, Minus, Network } from "lucide-react";
import { clusterLayout, connections, type Branch, projection } from "./graph";
import { SummaryCard, ZoomBar, TypeMark } from "./GraphUI";
import { summarize, weight } from "./visual";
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

const Summary = memo(SummaryCard);
function ClusterZoom() {
  const zoom = useStore((s) => s.transform[2]);
  return <ZoomBar zoom={zoom} cluster />;
}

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
  // React Flow applies every camera transform directly. At file scale the
  // scene itself needs updates only for a new detail level or view window.
  const zoom = useStore((s) => sceneZoom(s.transform[2]));
  const view = useStore(windowBounds, sameBounds);
  const pointer = useGraphHover(setHover);

  const [detail, setDetail] = useState(0);
  const timer = useRef<number>(undefined);
  const lastZoom = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Avoid mounting symbols and starting preview requests for levels that
  // a fast wheel gesture crosses in just a few frames. Pans stay live.
  function settle(z: number) {
    window.clearTimeout(timer.current);
    setDetail(sceneZoom(z));
  }
  function moving(z: number) {
    if (lastZoom.current === z) return;
    lastZoom.current = z;
    window.clearTimeout(timer.current);
    if (z < 0.5) setDetail(0);
    else timer.current = window.setTimeout(() => settle(z), 65);
  }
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
  const levels = useMemo(() => {
    const cuts = new Set<number>([0]);
    function collect(b: Branch) {
      if (!b.children.length) return;
      cuts.add(threshold(b));
      b.children.forEach(collect);
    }
    layout.blocks.forEach(collect);
    return [...cuts].sort((a, b) => b - a);
  }, [layout]);
  const partitionZoom = levels.find((z) => zoom >= z)!;
  const { nodes, owners, edges } = useMemo(() => {
    const nodes: Branch[] = [];
    function visit(b: Branch, root = false) {
      if (!b.children.length) {
        nodes.push(b);
        return;
      }
      const split =
        (root && layout.blocks.length === 1) || partitionZoom >= threshold(b);
      if (split) b.children.forEach((c) => visit(c));
      else nodes.push(b);
    }
    layout.blocks.forEach((b) => visit(b, true));
    return { nodes, ...projection(nodes, routes) };
  }, [layout, routes, partitionZoom]);
  const stats = useMemo(() => {
    const cache = new Map<Branch, ReturnType<typeof summarize>>();
    function visit(b: Branch) {
      cache.set(b, summarize(files, b.files));
      b.children.forEach(visit);
    }
    layout.blocks.forEach(visit);
    return cache;
  }, [layout, files]);
  const [keyOpen, showKey] = useState(false);
  const aggregate = useMemo(() => summarize(files, members), [files, members]);
  const active = owners.get(hover ?? (pinned ? select : -1));
  const keyStats = active ? stats.get(active)! : aggregate;
  const hovered = hover !== null && active ? stats.get(active) : undefined;
  const scale = (b: Branch) =>
    zoom >= 0.5
      ? 1
      : layout.blocks.some((root) => root === b)
        ? Math.min(layout.cellW / 280, layout.cellH / 180, 0.74 / zoom)
        : Math.min(b.width / 270, b.height / 155, 0.74 / zoom);
  const visible = nodes.filter((b) => {
    const z = scale(b);
    return intersects(
      view,
      b.x - 113 * z,
      b.y - 80 * z,
      b.x + 113 * z,
      b.y + 80 * z,
    );
  });
  const highlighted = new Set<Branch>();
  const wires = edges.map(({ a, b, count, label }) => {
    const near = a === active || b === active;
    if (near) highlighted.add(a === active ? b : a);
    if (!intersects(view, a.x, a.y, b.x, b.y)) return null;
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
          vectorEffect="non-scaling-stroke"
          strokeWidth={weight(count) + (near ? 0.85 : 0)}
          markerEnd={near ? "url(#activeArrow)" : "url(#arrow)"}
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
  const layerWidth = view.right - view.left,
    layerHeight = view.bottom - view.top;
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
          onMoveStart={pointer.onMoveStart}
          onMove={(_, v) => moving(v.zoom)}
          onMoveEnd={(_, v) => {
            settle(v.zoom);
            pointer.onMoveEnd();
          }}
          zoomOnDoubleClick={false}
        >
          <ViewportPortal>
            <div
              className="atlas"
              style={{ width: layout.width, height: layout.height }}
            >
              <svg
                className="wires"
                style={{
                  left: view.left,
                  top: view.top,
                  width: layerWidth,
                  height: layerHeight,
                }}
                viewBox={[view.left, view.top, layerWidth, layerHeight].join(
                  " ",
                )}
              >
                <defs>
                  {["arrow", "activeArrow"].map((id, j) => (
                    <marker
                      key={id}
                      id={id}
                      markerUnits="userSpaceOnUse"
                      viewBox="0 0 10 10"
                      markerWidth={11 / zoom}
                      markerHeight={11 / zoom}
                      refX={10}
                      refY={5}
                      orient="auto"
                    >
                      <path
                        d="M0 0 L10 5 L0 10Z"
                        fill={j ? "#62dcb7" : "#95badc"}
                      />
                    </marker>
                  ))}
                </defs>
                {wires}
              </svg>
              {visible.map((b) => {
                const i = b.hub,
                  f = files[i],
                  group = b.files.length > 1;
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
                    : focus(i);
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
                    onMouseEnter={(e) => pointer.hover(i, e.currentTarget)}
                    onMouseLeave={() => pointer.hover(null)}
                    onClick={open}
                  >
                    {!group && zoom >= 0.5 && detail < 0.5 ? (
                      <button className="travelName">{basename(f)}</button>
                    ) : group || zoom < 0.85 || detail < 0.85 ? (
                      <Summary
                        f={f}
                        count={b.files.length}
                        stats={stats.get(b)!}
                        tiny={zoom * scale(b) < 0.49}
                      />
                    ) : (
                      card(i, detail, show)
                    )}
                  </div>
                );
              })}
            </div>
          </ViewportPortal>
        </ReactFlow>
        {hover !== null && active && (
          <div className="pathHint">{files[hover].path}</div>
        )}
        <div className="legend mapKey">
          <button aria-expanded={keyOpen} onClick={() => showKey(!keyOpen)}>
            {hover !== null && active && hovered ? (
              <>
                {basename(files[hover])} ·{" "}
                {active.files.length > 1
                  ? active.files.length + " files"
                  : hovered.mix[0][0]}{" "}
                · <em>+{hovered.add}</em> <i>−{hovered.del}</i>
              </>
            ) : (
              nodes.length + " nodes · " + members.length + " files"
            )}{" "}
            · Key {keyOpen ? "−" : "+"}
          </button>
          {keyOpen && (
            <div className="keyBody">
              {keyStats.mix.map(([key, n]) => (
                <span key={key}>
                  <TypeMark kind={key} />
                  {key}
                  <b>{n}</b>
                </span>
              ))}
              <hr />
              {keyStats.roles.length > 0 && (
                <>
                  Roles · included above
                  {keyStats.roles.map(([key, n]) => (
                    <span key={key}>
                      <TypeMark kind={key} />
                      {key}
                      <b>{n}</b>
                    </span>
                  ))}
                  <hr />
                </>
              )}
              Top stripe shows file types. Test and ROS roles can overlap. +N
              counts additional categories.
              <p>
                Bottom bar shows edited lines on a log scale. <em>Added</em> ·{" "}
                <i>Removed</i>
              </p>
              Thicker arrows connect more file pairs.
            </div>
          )}
        </div>
        <div className="tools">
          <button title="Zoom out" onClick={() => flow.zoomOut()}>
            <Minus />
          </button>
          <ClusterZoom />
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
