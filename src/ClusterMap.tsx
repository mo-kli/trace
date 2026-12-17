import { dependents, edgeTint } from "./logic";
import { Signals } from "./LogicGuide";
import { useCamera } from "./camera";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { sceneZoom, windowBounds, sameBounds, intersects } from "./viewport";
import { useGraphHover } from "./useGraphHover";
import {
  useStore,
  useStoreApi,
  ReactFlow,
  useReactFlow,
  ViewportPortal,
} from "@xyflow/react";
import { Maximize, Plus, Minus, Network } from "lucide-react";
import type { Branch } from "./graph";
import { threshold, type Layout, type Partition } from "./clusterScene";
import { useClusterScene } from "./useClusterScene";
import { SummaryCard, ZoomBar, TypeMark } from "./GraphUI";
import { weight } from "./visual";
import { FileInfo, index, basename } from "./model";

export type Cluster = { members: number[]; number: number };
type Props = {
  feature?: {
    behavior?: {
      phase: string;
      proof: (
        a: number,
        b: number,
      ) => { title: string; open: () => void } | undefined;
      jump?: { id: number };
      summary: (i: number, group: number[], tiny: boolean) => React.ReactNode;
    };
    title: (i: number) => string;
    tools: React.ReactNode;
    shared: (i: number) => boolean;
  };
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

export function ClusterMap(props: Props) {
  const {
    cluster: { members },
    files,
    links,
  } = props;
  const input = useMemo(
    () => ({
      members,
      files,
      links,
      behavior: !!props.feature?.behavior,
      compact: !!props.feature && !props.feature.behavior,
    }),
    [members, files, links, !!props.feature, !!props.feature?.behavior],
  );
  const { ready, queue } = useClusterScene(input);
  if (!ready)
    return (
      <section>
        <header className="graphBar">
          <button className="mode" onClick={props.overview}>
            Overview
          </button>
          <span role="status">
            Mapping {members.length} {props.feature ? "units" : "files"}…
          </span>
        </header>
      </section>
    );
  return (
    <Scene
      {...props}
      layout={ready.layout}
      partition={ready.partition}
      queue={queue}
    />
  );
}

function Scene({
  feature,
  layout,
  partition,
  queue,
  cluster,
  files,
  select,
  hover,
  setHover,
  choose,
  card,
  focus,
  overview,
}: Props & {
  layout: Layout;
  partition: Partition;
  queue: ReturnType<typeof useClusterScene>["queue"];
}) {
  const flow = useReactFlow();
  const store = useStoreApi();
  const [fitted, setFitted] = useState(false);
  const [{ zoom, view }, setFrame] = useState(() => {
    const state = store.getState();
    return { zoom: sceneZoom(state.transform[2]), view: windowBounds(state) };
  });
  useEffect(() => {
    if (!fitted) return;
    let frame = 0,
      level = -1;
    function draw() {
      frame = 0;
      const state = store.getState();
      const zoom = sceneZoom(state.transform[2]),
        view = windowBounds(state);
      setFrame((old) =>
        old.zoom === zoom && sameBounds(old.view, view) ? old : { zoom, view },
      );
    }
    function sample() {
      const z = store.getState().transform[2];
      const next = layout.levels.find((value) => z >= value)!;
      if (next !== level) {
        level = next;
        queue.current?.request(level);
      }
      if (!frame) frame = requestAnimationFrame(draw);
    }
    sample();
    const unsubscribe = store.subscribe((state, prev) => {
      if (
        state.transform !== prev.transform ||
        state.width !== prev.width ||
        state.height !== prev.height
      )
        sample();
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [layout, queue, store, fitted]);
  const camera = useCamera();
  const pointer = useGraphHover(setHover);

  const [detail, setDetail] = useState(0);
  const timer = useRef<number>(undefined);
  const lastZoom = useRef(0);
  const lastMove = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Avoid mounting symbols and starting preview requests for levels that
  // a fast wheel gesture crosses in just a few frames. Pans stay live.
  function settle(z: number) {
    window.clearTimeout(timer.current);
    setDetail(sceneZoom(z));
  }
  function moving(z: number) {
    if (lastZoom.current === z) return;
    // Refine promptly on slow input. If frames are late or zoom changes
    // rapidly, let the next camera sample supersede this detail request.
    const now = performance.now();
    const elapsed = now - lastMove.current;
    const fast = Math.abs(Math.log(z / lastZoom.current)) > 0.055;
    lastMove.current = now;
    lastZoom.current = z;
    window.clearTimeout(timer.current);
    if (z < 0.5) setDetail(0);
    else
      timer.current = window.setTimeout(
        () => settle(z),
        fast || elapsed > 24 ? 65 : 24,
      );
  }
  const [pinned, pin] = useState(false);
  const prev = useRef(select);
  const { members } = cluster;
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
  const behavior = feature?.behavior;
  useEffect(() => {
    if (behavior?.jump) locate(behavior.jump.id, 1.35);
  }, [behavior?.jump]);
  const { stats, aggregate, branches } = layout;
  const { nodes, owners, edges } = useMemo(() => {
    const nodes = partition.nodes.map((id) => branches[id]);
    const owners = new Map<number, Branch>();
    for (const node of nodes) for (const id of node.files) owners.set(id, node);
    const edges = (
      (behavior?.phase === "Before"
        ? partition.prior
        : behavior?.phase === "After"
          ? partition.next
          : undefined) ?? partition.edges
    ).map((e) => ({
      ...e,
      a: branches[e.a],
      b: branches[e.b],
    }));
    return { nodes, owners, edges };
  }, [branches, partition, behavior?.phase]);
  const [keyOpen, showKey] = useState(false);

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
  const impact = useMemo(
    () => dependents(hover === null ? undefined : active, edges),
    [edges, hover, active],
  );
  const highlighted = new Set<Branch>();
  const wires = edges.map(({ a, b, count, label, route }) => {
    const near = a === active || b === active;
    if (near) highlighted.add(a === active ? b : a);
    if (!route && !intersects(view, a.x, a.y, b.x, b.y)) return null;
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
    const path = route
      ? route.points.map((p, i) => (i ? "L" : "M") + p.x + " " + p.y).join(" ")
      : vertical
        ? `M${x} ${y} C${x} ${my} ${u} ${my} ${u} ${v}`
        : `M${x} ${y} C${mx} ${y} ${mx} ${v} ${u} ${v}`;
    const caption =
      count > 1
        ? String(count)
        : (near || (behavior && edges.length < 15)) &&
            zoom > (route?.points ? 0.31 : 0.48)
          ? (behavior ? label.split(", ")[0] : label).slice(0, 22)
          : "";
    const proof =
      behavior && a.files.length === 1 && b.files.length === 1
        ? behavior.proof(a.hub, b.hub)
        : undefined;
    const tint = edgeTint(label);
    const traced = impact.has(a) && impact.has(b);
    return (
      <g
        key={a.hub + "-" + b.hub}
        opacity={
          near || traced ? 1 : active ? (tint ? 0.68 : 0.2) : tint ? 1 : 0.66
        }
      >
        <path
          d={path}
          fill="none"
          strokeDasharray={
            (feature && label === "context") ||
            (behavior && count === 1 && label.split(", ")[0].endsWith("result"))
              ? "5 4"
              : undefined
          }
          stroke={
            tint
              ? tint
              : near
                ? "#62dcb7"
                : traced
                  ? "#8bcaff"
                  : feature?.shared(b.hub)
                    ? "#ffcd70"
                    : "#7597bb"
          }
          vectorEffect="non-scaling-stroke"
          strokeWidth={weight(count) + (near || tint ? 0.85 : 0)}
          markerEnd={near ? "url(#activeArrow)" : "url(#arrow)"}
        />
        {proof && (
          <path
            className="nopan"
            d={path}
            fill="none"
            stroke="transparent"
            strokeWidth={12 / zoom}
            style={{ pointerEvents: "stroke", cursor: "pointer" }}
            onClick={proof.open}
          >
            <title>{proof.title}</title>
          </path>
        )}
        {caption &&
          (near || (count > 1 && edges.length < 75) || edges.length < 25) && (
            <text
              x={route?.x ?? (x + u) / 2}
              y={route?.y ?? (y + v) / 2}
              textAnchor="middle"
              fill={tint ?? "#d2e6ff"}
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
        {feature ? (
          <>
            {feature.tools}
            <button className="mode" onClick={() => fit()}>
              Fit
            </button>
            <button
              className="mode"
              disabled={select < 0}
              onClick={() => locate(select)}
            >
              Locate
            </button>
          </>
        ) : (
          <>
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
          </>
        )}
      </header>
      <div className="canvas clusterMap">
        <ReactFlow
          nodes={[]}
          edges={[]}
          onInit={async () => {
            if (camera.initial && (!feature || behavior))
              await flow.setViewport(camera.initial);
            else await fit(0);
            setFitted(true);
          }}
          minZoom={0.001}
          maxZoom={2.2}
          onMoveStart={pointer.onMoveStart}
          onMove={(_, v) => {
            camera.save(v);
            moving(v.zoom);
          }}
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
                        : impact.has(b)
                          ? "affected"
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
                    {!feature && group && (
                      <Signals files={b.files.map((id) => files[id])} />
                    )}
                    {behavior ? (
                      group ? (
                        behavior.summary(i, b.files, zoom * scale(b) < 0.49)
                      ) : (
                        card(i, detail, show)
                      )
                    ) : feature && !group && zoom >= 0.5 ? (
                      card(i, detail, show)
                    ) : !group && zoom >= 0.5 && detail < 0.5 ? (
                      <button className="travelName">
                        {feature?.title(i) ?? basename(f)}
                      </button>
                    ) : group || zoom < 0.85 || detail < 0.85 ? (
                      <Summary
                        unit={feature?.title(i)}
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
          <div className="pathHint">
            {files[hover].path}
            {impact.size > 0
              ? " · " +
                impact.size +
                " potential dependent" +
                (impact.size === 1 ? "" : "s")
              : ""}
          </div>
        )}
        {behavior ? (
          <div className="legend behaviorKey">
            {members.length} symbols · <em>+ New</em> <i>− Removed</i> · Dashed
            = result passed
          </div>
        ) : (
          <div className="legend mapKey">
            <button aria-expanded={keyOpen} onClick={() => showKey(!keyOpen)}>
              {hover !== null && active && hovered ? (
                <>
                  {basename(files[hover])} ·{" "}
                  {active.files.length > 1
                    ? active.files.length + (feature ? " units" : " files")
                    : hovered.mix[0][0]}{" "}
                  · <em>+{hovered.add}</em> <i>−{hovered.del}</i>
                </>
              ) : (
                nodes.length +
                " nodes · " +
                members.length +
                (feature ? " units" : " files")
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
        )}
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
