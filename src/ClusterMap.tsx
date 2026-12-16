import { useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, useReactFlow, ViewportPortal } from "@xyflow/react";
import { Maximize, Plus, Minus, Network } from "lucide-react";
import { clusterLayout, connections, refCode } from "./graph";
import { FileInfo, index, basename } from "./model";

export type Cluster = { members: number[]; number: number; subset?: number[] };
type Props = {
  cluster: Cluster;
  files: FileInfo[];
  links: ReturnType<typeof index>;
  select: number;
  hover: number | null;
  setHover: (i: number | null) => void;
  choose: (i: number, line?: number) => void;
  preview: (
    i: number,
    open: (id: number, line?: number) => void,
  ) => React.ReactNode;
  focus: (i: number) => void;
  scope: (ids?: number[]) => void;
  overview: () => void;
};

// One status-colored cell per member, at the same scale across all hub cards.
function Field({
  members,
  files,
  capacity,
}: {
  members: number[];
  files: FileInfo[];
  capacity: number;
}) {
  const columns = Math.max(16, Math.ceil(Math.sqrt(capacity / 4)) * 4);
  const unit = 212 / columns;
  return (
    <svg className="field" viewBox="0 0 212 56" aria-hidden="true">
      {members.map((i, k) => (
        <rect
          key={i}
          x={(k % columns) * unit}
          y={Math.floor(k / columns) * unit}
          width={unit * 0.8}
          height={unit * 0.8}
          rx={unit * 0.15}
          fill={
            files[i].status === "Added"
              ? "#65dcb0"
              : files[i].status === "Deleted"
                ? "#ff8e9b"
                : "#81aeff"
          }
        />
      ))}
    </svg>
  );
}

export function ClusterMap({
  cluster,
  files,
  links,
  select,
  hover,
  setHover,
  choose,
  preview,
  focus,
  scope,
  overview,
}: Props) {
  const flow = useReactFlow();
  const { members } = cluster;
  const layout = useMemo(
    () => clusterLayout(members, links, files),
    [members, links, files],
  );
  const visible = cluster.subset ?? members;
  const block = cluster.subset
    ? layout.blocks.find((b) => b.hub === visible[0])
    : undefined;
  const routes = useMemo(
    () => connections(new Set(visible), links),
    [visible, links],
  );
  const [zoom, setZoom] = useState(1);
  const [far, setFar] = useState(!block && members.length > 12);
  const base = useRef(0);
  const scale = Math.min(layout.cellW / 310, layout.cellH / 230);
  const capacity = Math.max(...layout.blocks.map((b) => b.files.length));
  const [pinned, pin] = useState(false);
  const active =
    hover !== null && layout.points.has(hover) ? hover : pinned ? select : -1;
  const fit = (duration = 250) =>
    flow.fitBounds(
      { x: 0, y: 0, width: layout.width, height: layout.height },
      { padding: 0.06, duration },
    );
  function locate(id: number) {
    const p = layout.points.get(id);
    if (p) {
      setFar(false);
      flow.setCenter(p.x + 92, p.y + 30, {
        zoom: Math.max(flow.getZoom(), 1.15),
        duration: 280,
      });
    }
  }
  function enter(i: number) {
    const group = layout.blocks.find((b) => b.hub === i)!;
    pin(false);
    previous.current = i;
    choose(i);
    scope(group.files);
    setFar(false);
    requestAnimationFrame(() =>
      flow.fitBounds(group, { padding: 0.1, duration: 280 }),
    );
  }
  function reset(hubs: boolean) {
    pin(false);
    scope();
    setFar(hubs);
    requestAnimationFrame(() => fit());
  }
  const previous = useRef(select);
  useEffect(() => {
    if (previous.current !== select) {
      pin(true);
      locate(select);
    }
    previous.current = select;
  }, [select]);
  const highlighted = routes.filter(
    (e) => e.from === active || e.to === active,
  );
  const detail = zoom >= 1.32;
  const compact = zoom < 0.5;
  const fields = useMemo(
    () =>
      layout.blocks.map((b) => (
        <Field
          key={b.hub}
          members={b.files}
          files={files}
          capacity={capacity}
        />
      )),
    [layout, files, capacity],
  );
  return (
    <section>
      <header className="graphBar">
        <Network />
        <button className="mode" onClick={overview}>
          Overview
        </button>
        <b>
          Cluster {cluster.number} · {block ? visible.length + " of " : ""}
          {members.length} files
        </b>
        <div className="grow" />
        <button
          className="mode"
          aria-pressed={far}
          onClick={() => {
            reset(true);
          }}
        >
          Hubs
        </button>
        <button
          className="mode"
          aria-pressed={!far && !block}
          onClick={() => {
            reset(false);
          }}
        >
          Files
        </button>
        <button
          className="mode"
          title="Inspect up to 12 nearby files"
          onClick={() => focus(select)}
        >
          Focus
        </button>
      </header>
      <div className="canvas clusterMap">
        <ReactFlow
          nodes={[]}
          edges={[]}
          onInit={async () => {
            await fit(0);
            base.current = flow.getZoom();
            if (block) flow.fitBounds(block, { padding: 0.1 });
          }}
          minZoom={0.002}
          maxZoom={2}
          onMove={(event, v) => {
            setZoom(v.zoom);
            if (event && base.current) {
              if (far && v.zoom > base.current * 1.35) {
                const pointer = event as MouseEvent;
                let target = layout.owner.get(active < 0 ? select : active)!;
                if (Number.isFinite(pointer.clientX)) {
                  const p = flow.screenToFlowPosition({
                    x: pointer.clientX,
                    y: pointer.clientY,
                  });
                  let min = Infinity;
                  for (const [hub, c] of layout.centers) {
                    const d = Math.hypot(c.x - p.x, c.y - p.y);
                    if (d < min) {
                      min = d;
                      target = hub;
                    }
                  }
                }
                requestAnimationFrame(() => enter(target));
              }
              if (
                !far &&
                v.zoom <= base.current * 1.04 &&
                v.zoom < zoom &&
                members.length > 12
              )
                requestAnimationFrame(() => reset(true));
            }
          }}
          zoomOnDoubleClick={false}
        >
          <ViewportPortal>
            <div
              className={"atlas " + (compact ? "compact" : "")}
              style={{ width: layout.width, height: layout.height }}
            >
              {far ? (
                <>
                  <svg
                    className="wires"
                    width={layout.width}
                    height={layout.height}
                  >
                    {layout.bridges.map(({ a, b, count }) => {
                      const u = layout.centers.get(a)!,
                        v = layout.centers.get(b)!;
                      return (
                        <line
                          key={a + "-" + b}
                          x1={u.x}
                          y1={u.y}
                          x2={v.x}
                          y2={v.y}
                          stroke="#6889ac"
                          strokeWidth={
                            scale * Math.min(9, 1 + Math.log2(count + 1))
                          }
                        />
                      );
                    })}
                  </svg>
                  {layout.blocks.map((b, k) => {
                    const p = layout.centers.get(b.hub)!;
                    return (
                      <button
                        key={b.hub}
                        className={
                          "hub nopan " +
                          (layout.owner.get(active) === b.hub ? "lit" : "")
                        }
                        style={{
                          left: p.x,
                          top: p.y,
                          transform:
                            "translate(-50%,-50%) scale(" + scale + ")",
                        }}
                        title={
                          files[b.hub].path +
                          " · " +
                          b.degree +
                          " direct neighbors · " +
                          b.files.length +
                          " files including hub"
                        }
                        onMouseEnter={() => setHover(b.hub)}
                        onMouseLeave={() => setHover(null)}
                        onClick={() => {
                          enter(b.hub);
                        }}
                      >
                        <div>
                          <span className="refCode">{refCode(b.hub)}</span>
                          <b>{basename(files[b.hub])}</b>
                        </div>
                        <div>
                          <strong>{b.files.length} files</strong>
                          <small>{b.degree} direct links</small>
                        </div>
                        {fields[k]}
                        <span>Explore all {b.files.length} files →</span>
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  {(block ? [block] : layout.blocks).map((b) => (
                    <div
                      key={b.hub}
                      className="block"
                      style={{
                        left: b.x,
                        top: b.y,
                        width: b.width,
                        height: b.height,
                      }}
                    >
                      <b>{basename(files[b.hub])}</b>
                      <span>{b.files.length}</span>
                    </div>
                  ))}
                  <style>
                    {'.atlas [data-member="' +
                      (pinned ? select : -1) +
                      '"]{border-color:var(--mint);background:#17443f;z-index:3}.atlas [data-member="' +
                      active +
                      '"]{outline:4px solid var(--mint);z-index:4}'}
                  </style>
                  {visible.map((i) => {
                    const f = files[i],
                      pos = layout.points.get(i)!;
                    return (
                      <div
                        key={i}
                        data-member={i}
                        title={f.path}
                        className={
                          "tile nopan " +
                          (detail ? "detail " : "") +
                          f.status +
                          (layout.neighbors.get(active)?.has(i)
                            ? " neighbor"
                            : "")
                        }
                        style={{ left: pos.x, top: pos.y }}
                        onMouseEnter={() => setHover(i)}
                        onMouseLeave={() => setHover(null)}
                        onClick={() => {
                          pin(true);
                          choose(i);
                          if (pinned && select === i) locate(i);
                        }}
                        onDoubleClick={() =>
                          flow.setCenter(pos.x + 92, pos.y + 30, {
                            zoom: 1.75,
                            duration: 260,
                          })
                        }
                      >
                        <button className="tileHead">
                          <span className="refCode">{refCode(i)}</span>
                          <span className="grow">
                            <b>{basename(f)}</b>
                            <small>
                              <em>+{f.stats![0]}</em> <i>−{f.stats![1]}</i>
                            </small>
                          </span>
                        </button>
                        {detail
                          ? preview(i, (id, line) => {
                              pin(true);
                              previous.current = id;
                              choose(id, line);
                            })
                          : zoom >= 0.88 && (
                              <small className="tileSymbol">
                                {f.symbols
                                  .slice(0, 3)
                                  .map((s) => s.name)
                                  .join(" · ")}
                              </small>
                            )}
                      </div>
                    );
                  })}
                  <svg
                    className="wires"
                    width={layout.width}
                    height={layout.height}
                  >
                    <defs>
                      <marker
                        id="end"
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="5"
                        markerHeight="5"
                        orient="auto"
                      >
                        <path d="M0 0 L10 5 L0 10Z" fill="#61dec3" />
                      </marker>
                    </defs>
                    {(routes.length < 24
                      ? routes
                      : highlighted.length > 12
                        ? []
                        : highlighted
                    ).map((e) => {
                      const a = layout.points.get(e.from)!,
                        b = layout.points.get(e.to)!;
                      const dx = b.x - a.x,
                        dy = b.y - a.y;
                      const t = Math.min(
                        94 / Math.abs(dx),
                        (detail ? 42 : 32) / Math.abs(dy),
                      );
                      const near = e.from === active || e.to === active;
                      return (
                        <line
                          key={e.from + "-" + e.to}
                          x1={a.x + 92 + dx * t}
                          y1={a.y + 30 + dy * t}
                          x2={b.x + 92 - dx * t}
                          y2={b.y + 30 - dy * t}
                          stroke={near ? "#61dec3" : "#60758e"}
                          opacity={near ? 0.85 : 0.35}
                          strokeWidth={near ? (compact ? 6 : 2) : 1.6}
                          markerEnd={near ? "url(#end)" : undefined}
                        />
                      );
                    })}
                  </svg>
                </>
              )}
            </div>
          </ViewportPortal>
        </ReactFlow>
        <div className="legend" title={files[active]?.path}>
          {far
            ? layout.blocks.length + " hubs · One square per file"
            : active < 0
              ? "Hover for links · Click to highlight · Zoom for edits"
              : basename(files[active]) +
                " · " +
                layout.neighbors.get(active)!.size +
                " neighbors"}
        </div>
        <div className="tools">
          <button
            title="Zoom out"
            onClick={() => {
              if (!far && zoom <= base.current * 1.3) {
                requestAnimationFrame(() => reset(true));
              } else flow.zoomOut();
            }}
          >
            <Minus />
          </button>
          {Math.round(zoom * 100)}%
          <button
            title="Zoom in"
            onClick={() => {
              if (far) enter(layout.owner.get(active < 0 ? select : active)!);
              else flow.zoomIn();
            }}
          >
            <Plus />
          </button>
          <button
            title={block ? "Fit neighborhood" : "Fit cluster"}
            onClick={() =>
              block
                ? flow.fitBounds(block, { padding: 0.1, duration: 220 })
                : fit()
            }
          >
            <Maximize />
          </button>
        </div>
        <button
          className="focus"
          onClick={() => {
            pin(true);
            locate(select);
          }}
        >
          Locate file
        </button>
      </div>
    </section>
  );
}
