/// <reference types="vite/client" />
import { useRef, useEffect, useMemo, useState } from "react";
import { ReactFlow, useReactFlow, ViewportPortal } from "@xyflow/react";
import WorkerFactory from "./features.worker?worker&inline";
import { displayName, type Feature, type Unit } from "./features";
import type { FileInfo } from "./model";
import { ZoomBar } from "./GraphUI";
import { useCamera } from "./camera";

const cache = new WeakMap<number[], Feature[]>();
import { questionGraph } from "./questionGraph";
import type { ProposalState } from "./Groups";
type Props = ProposalState & {
  overlay: boolean;
  switchOverlay: (enable: boolean) => void;
  hidden: Set<number>;
  query: string;
  page: number;
  update: (q: string, p: number) => void;
  files: FileInfo[];
  changes: number[];
  select: number;
  line: number;
  go: (i: number, offset: number, line?: number) => void;
  leave: () => void;
  hover: number | null;
  setHover: (i: number | null) => void;
};
export function Features(props: Props) {
  const { changes, files, go, leave, select, line, hover, setHover } = props;
  const [baseRows, set] = useState(() => cache.get(changes));
  const [point, pointAt] = useState<Unit>();
  const [progress, report] = useState(0);
  const { query, page, update } = props;
  const camera = useCamera(),
    flow = useReactFlow();
  const [zoom, scale] = useState(camera.initial?.zoom ?? 1);
  useEffect(() => {
    if (baseRows) return;
    let worker: Worker;
    try {
      worker = new WorkerFactory();
      worker.onmessage = ({ data }) => {
        if (data.rows) {
          cache.set(changes, data.rows);
          set(data.rows);
        } else report(data.failed ? -1 : data.done);
      };
      worker.onerror = () => report(-1);
      worker.postMessage({
        base: location.origin,
        files: changes.map((i) => {
          const { path, status, symbols, before } = files[i];
          return [i, { path, status, symbols, before }];
        }),
      });
    } catch {
      report(-1);
    }
    return () => worker.terminate();
  }, [changes, files, baseRows]);
  const { overlay, proposal, hidden, checked, toggleCheck } = props;
  const [active, focus] = useState<number>();
  const rows = useMemo(
    () =>
      overlay && proposal && baseRows
        ? questionGraph(proposal, baseRows, files, hidden)
        : baseRows,
    [overlay, proposal, baseRows, files, hidden],
  );
  const count = useMemo(() => {
    const counts = new Map<Unit, number>();
    for (const row of rows ?? [])
      for (const u of row.support) counts.set(u, (counts.get(u) ?? 0) + 1);
    return counts;
  }, [rows]);
  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return (rows ?? []).filter(
      (r) =>
        !q ||
        [r.anchor, ...r.support].some((u) =>
          (displayName(u) + " " + (files[u.file]?.path ?? u.sample))
            .toLowerCase()
            .includes(q),
        ),
    );
  }, [rows, files, query]);
  const anchors = filtered.slice(page * 6, page * 6 + 6);
  const targets = [...new Set(anchors.flatMap((r) => r.support))];
  const left = new Map<Unit, number>(),
    right = new Map<Unit, number>();
  let y = 0;
  for (const { anchor, support } of anchors) {
    const start = y;
    for (const u of support)
      if (!right.has(u)) {
        right.set(u, y);
        y += 108;
      }
    if (y === start) y += 108;
    left.set(anchor, (start + y - 108) / 2);
  }
  const width = targets.length ? 524 : 222;
  function reset(fit = false) {
    const el = document.querySelector(".featureCanvas")!;
    if (!el) return;
    const z = Math.min(
      1,
      (el.clientWidth - 24) / width,
      fit ? (el.clientHeight - 80) / Math.max(y, 1) : 1,
    );
    flow.setViewport({
      x: (el.clientWidth - width * z) / 2,
      y: 14,
      zoom: Math.max(0.03, z),
    });
  }
  const last = useRef({ page, query });
  useEffect(() => {
    if (rows && (page !== last.current.page || query !== last.current.query))
      reset();
    last.current = { page, query };
  }, [page, query, rows]);
  function changePage(n: number) {
    update(query, n);
  }
  function card(u: Unit, top: number, x: number) {
    const shared = count.get(u) ?? 0;
    const k = u.question;
    if (k !== undefined)
      return (
        <button
          key={"q" + k}
          className={
            "featureNode questionNode nopan " + (active === k ? "active" : "")
          }
          style={{ top, left: x }}
          onMouseEnter={() => pointAt(u)}
          onMouseLeave={() => pointAt(undefined)}
          onClick={() => focus(k)}
          title={u.name + " · " + u.sample}
        >
          <small>
            {checked.has(k) ? "✓ Complete" : "Review check"} · {k + 1}
          </small>
          <b>{u.name}</b>
          <span>{u.sample}</span>
        </button>
      );
    const selected =
      u.file === select && line === (overlay ? u.line : -u.offset);
    return (
      <button
        key={x + ":" + top}
        className={
          "featureNode nopan " +
          (selected
            ? "active "
            : (point ? point === u : hover === u.file)
              ? "linked "
              : "") +
          (shared > 1 ? "shared" : "")
        }
        style={{ left: x, top }}
        title={displayName(u) + " · " + files[u.file].path + " · " + u.sample}
        onMouseEnter={() => {
          pointAt(u);
          setHover(u.file);
        }}
        onMouseLeave={() => {
          pointAt(undefined);
          setHover(null);
        }}
        onClick={() => go(u.file, u.offset, overlay ? u.line : 0)}
      >
        <small>
          {shared > 1 ? "Shared ×" + shared + " · " : ""}
          {u.kind} <em>+{u.add}</em> <i>−{u.del}</i>
        </small>
        <b>{displayName(u)}</b>
        <span>
          {files[u.file].path.split("/").pop()}{" "}
          {u.line > 0 && (overlay || u.add ? "L" : "old L") + u.line}
        </span>
        <code>{u.sample}</code>
      </button>
    );
  }
  return (
    <section>
      <header className="graphBar">
        <button className="mode" onClick={leave}>
          ← Graph
        </button>
        {proposal && (
          <button
            className="mode"
            aria-pressed={overlay}
            onClick={() => props.switchOverlay(!overlay)}
          >
            {overlay ? "Inferred links" : "MCP checks"}
          </button>
        )}
        <input
          aria-label="Filter features"
          placeholder="Symbol or path"
          value={query}
          onChange={(e) => {
            update(e.target.value, 0);
          }}
        />
        <button disabled={!page} onClick={() => changePage(page - 1)}>
          ‹
        </button>
        {filtered.length
          ? page * 6 + 1 + "–" + Math.min(page * 6 + 6, filtered.length)
          : 0}{" "}
        / {filtered.length}
        <button
          disabled={(page + 1) * 6 >= filtered.length}
          onClick={() => changePage(page + 1)}
        >
          ›
        </button>
      </header>
      {overlay && active !== undefined && proposal?.[active] && (
        <div className="questionPanel">
          <strong>{proposal[active].title}</strong>
          <p>{proposal[active].check}</p>
          <button onClick={() => toggleCheck(active)}>
            {checked.has(active) ? "Reopen check" : "Complete check"}
          </button>
          <button onClick={() => focus(undefined)}>Close</button>
        </div>
      )}
      {rows && !filtered.length && (
        <p>No matching changes. Check search and hidden tests.</p>
      )}
      {!rows ? (
        <p>
          {progress < 0
            ? "Could not load changes. Reopen Features to retry."
            : "Reading changes · " + progress + " / " + changes.length}
        </p>
      ) : (
        <div className="canvas featureCanvas">
          <ReactFlow
            nodes={[]}
            edges={[]}
            minZoom={0.03}
            maxZoom={3.2}
            onInit={() => {
              if (camera.initial) flow.setViewport(camera.initial);
              else reset();
            }}
            onMove={(_, v) => {
              camera.save(v);
              scale(v.zoom);
            }}
          >
            <ViewportPortal>
              <div className="atlas" style={{ width, height: y }}>
                <svg style={{ width, height: y, position: "absolute" }}>
                  {anchors.flatMap(({ anchor, support, edited }) =>
                    support.map((u) => {
                      const a = left.get(anchor)! + 48,
                        b = right.get(u)! + 48;
                      return (
                        <path
                          key={a + "-" + b}
                          d={`M222 ${a} C265 ${a},259 ${b},302 ${b}`}
                          fill="none"
                          stroke={
                            (
                              point
                                ? point === anchor || point === u
                                : hover === anchor.file || hover === u.file
                            )
                              ? "#fff"
                              : count.get(u)! > 1
                                ? "#ffcd70"
                                : "#57d7bf"
                          }
                          strokeDasharray={edited.has(u) ? undefined : "5 4"}
                          strokeWidth={edited.has(u) ? 2.5 : 1.5}
                        />
                      );
                    }),
                  )}
                </svg>
                {[...left].map(([u, top]) => card(u, top, 0))}
                {[...right].map(([u, top]) => card(u, top, 302))}
              </div>
            </ViewportPortal>
          </ReactFlow>
          <div className="tools">
            <button onClick={() => reset(true)}>Fit</button>
            <ZoomBar zoom={zoom} />
            <button onClick={() => reset()}>Reset</button>
          </div>
          <div className="legend">
            {overlay
              ? "MCP proposal · Gold indicates shared references"
              : "Solid · edited lines　Dashed · context　Gold · shared"}
          </div>
        </div>
      )}
    </section>
  );
}
