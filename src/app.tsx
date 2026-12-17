import { dependents, edgeTint } from "./logic";
import { LogicGuide, Signals, Lens } from "./LogicGuide";
import { BehaviorGraph } from "./BehaviorGraph";
import { Picker } from "./Picker";
import { api, setSession } from "./session";
import type { ReviewQuestion } from "./groups";
import { QuestionMap } from "./QuestionMap";
import { Checkpoint } from "./Checkpoint";
import { atBase, consumers, diffLinks } from "./architecture";
import { Groups } from "./Groups";
import { Architecture } from "./Architecture";
import { Divider } from "./Divider";
import { useCamera, CameraContext, type Camera } from "./camera";
import { useGraphHover } from "./useGraphHover";
import { ZoomBar, SummaryCard, TypeMark } from "./GraphUI";
import { weight, summarize, family, testPath } from "./visual";
import { impact } from "./impact";
import { ClusterMap, type Cluster } from "./ClusterMap";
import { priority, hint } from "./priority";
import { useEffect, useMemo, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ReactFlow,
  getViewportForBounds,
  BaseEdge,
  type EdgeProps,
  Background,
  MarkerType,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  Position,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { focusStop } from "./focusZoom";
import { clusters, neighborhood, connections, refCode } from "./graph";
import { Overview, Delta } from "./Overview";
import {
  flowSource,
  sourceMarks,
  changedLines,
  flowChanges,
  functionEdits,
} from "./graph";
import dagre from "dagre";
import {
  GitBranch,
  GitPullRequest,
  Search,
  Check,
  Box,
  FileCode2,
  Folder,
  ChevronRight,
  ChevronDown,
  Network,
  Minus,
  Plus,
  Maximize,
  ArrowDownRight,
  ArrowUpLeft,
  PanelLeft,
  Keyboard,
  X,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Expand,
  Shrink,
} from "lucide-react";
import hl from "highlight.js/lib/core";
import cpp from "highlight.js/lib/languages/cpp";
import py from "highlight.js/lib/languages/python";
import "./style.css";
import { Review, FileInfo, index, basename, msg, kind, title } from "./model";
hl.registerLanguage("cpp", cpp);
hl.registerLanguage("python", py);
const icons = (f: FileInfo) => <TypeMark kind={family(f)} />;
const stats = (f: FileInfo) =>
  f.stats && (
    <small>
      <em>+{f.stats[0]}</em> <i>−{f.stats[1]}</i>
    </small>
  );
type Point = { x: number; y: number };
function RoutedEdge({ data, markerEnd, style, label }: EdgeProps) {
  const { points, x, y } = data as { points: Point[]; x: number; y: number };
  // Dagre chooses the side of each card, including for feedback edges.
  const path = points
    .map((p, i) => (i ? "L" : "M") + p.x + " " + p.y)
    .join(" ");
  return (
    <BaseEdge
      path={path}
      markerEnd={markerEnd}
      style={style}
      label={label}
      labelX={x}
      labelY={y}
      labelStyle={{ fill: "#bacce3", fontFamily: "monospace", fontSize: 12 }}
      labelBgStyle={{ fill: "#101722" }}
      labelBgPadding={[5, 3]}
    />
  );
}
const edgeTypes = { routed: RoutedEdge };
type Chart = {
  steps: { kind: string; text: string; line: number; end: number }[];
  edges: [number, number, string][];
  entry: number;
  last: number;
  patch: string;
  error?: string;
};
function FunctionFlow({
  file,
  id,
  line,
  go,
  leave,
}: {
  file: FileInfo;
  id: number;
  line: number;
  go: (line: number) => void;
  leave: () => void;
}) {
  const functions = file.symbols.filter((s) => s.kind === "Function");
  const [k, pick] = useState(-1);
  const [query, filter] = useState("");
  const [patch, setPatch] = useState<string>();
  useEffect(() => {
    const abort = new AbortController();
    fetch(api + "/file/" + id, { signal: abort.signal })
      .then((r) => r.json())
      .then((data) => setPatch(data.patch))
      .catch(() => {
        if (!abort.signal.aborted) setPatch("Patch unavailable");
      });
    return () => abort.abort();
  }, [id]);
  const entries = useMemo(
    () => functionEdits(file, patch ?? ""),
    [file, patch],
  );
  const edited = entries.filter((e) => e.volume);
  const visible = entries.filter((e) =>
    e.symbol.signature.toLowerCase().includes(query.trim().toLowerCase()),
  );
  function inspect(i: number) {
    setCursor(-1);
    set(undefined);
    pick(i);
    if (i >= 0) go(functions[i].line);
  }
  const [cursor, setCursor] = useState(-1);
  const [data, set] = useState<Chart | null>();
  const flow = useReactFlow();
  useEffect(() => {
    const abort = new AbortController();
    set(undefined);
    if (k < 0) return;
    fetch(api + "/flow/" + id + "/" + k, { signal: abort.signal })
      .then((r) => r.json())
      .then(set)
      .catch(() => {
        if (!abort.signal.aborted) set(null);
      });
    return () => abort.abort();
  }, [id, k]);
  const graph = useMemo(() => {
    if (!data?.steps) return null;
    const reachable = new Set([data.entry]);
    for (const n of reachable)
      for (const [a, b] of data.edges) if (a === n) reachable.add(b);
    const g = new dagre.graphlib.Graph({ multigraph: true }).setGraph({
      ranksep: 30,
      nodesep: 35,
      edgesep: 25,
    });
    for (const i of reachable) g.setNode(String(i), { width: 226, height: 58 });
    const routes = data.edges.filter(([a]) => reachable.has(a));
    routes.forEach(([a, b, label], j) =>
      g.setEdge(
        String(a),
        String(b),
        { width: label.length * 9, height: label ? 18 : 0, labelpos: "c" },
        String(j),
      ),
    );
    dagre.layout(g);
    const edges = routes.map(([a, b, label], j) => {
      const route = g.edge(String(a), String(b), String(j));
      const color =
        label === "yes" ? "#65dcb0" : label === "no" ? "#efa56d" : "#8197b3";
      return {
        source: String(a),
        target: String(b),
        id: String(j),
        type: "routed",
        label: label || undefined,
        data: { points: route.points, x: route.x, y: route.y },
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: { stroke: color, strokeWidth: 1.6 },
      };
    });
    const anchors = new Map<number, number>();
    const counts = flowChanges(
      data.patch,
      file.status === "Deleted",
      data.steps,
      reachable,
      data.last,
      anchors,
    );
    const changes = [...reachable]
      .filter((i) => {
        const c = counts[i];
        return c.added + c.removed + c.gap;
      })
      .sort((a, b) => data.steps[a].line - data.steps[b].line);
    const nodes = [...reachable].map((i) => {
      const n = data.steps[i],
        pos = g.node(String(i));
      const { added, removed, gap } = counts[i];
      const minus = removed + gap;
      const changed = added + minus > 0;
      const text = n.kind === "Entry" ? functions[k].signature : n.text;
      return {
        id: String(i),
        position: { x: pos.x - 113, y: pos.y - 29 },
        data: {
          label: (
            <div
              className={
                "step " +
                n.kind +
                (changed
                  ? " touched " +
                    (added ? (minus ? "mixed" : "insert") : "remove")
                  : "")
              }
              title={
                text + (gap ? "\n" + gap + " lines removed near this step" : "")
              }
            >
              <div>
                {n.kind} {n.line ? " · L" + n.line : ""}{" "}
                {changed && (
                  <strong className="stepStats">
                    {gap > 0 && "near "}
                    {added > 0 && <span>+{added}</span>}{" "}
                    {minus > 0 && <b>−{minus}</b>}
                  </strong>
                )}
              </div>
              <code>{text}</code>
            </div>
          ),
        },
      };
    });
    return {
      edges,
      nodes,
      changes,
      anchors,
      added: counts.reduce((s, c) => s + c.added, 0),
      removed: counts.reduce((s, c) => s + c.removed + c.gap, 0),
    };
  }, [data, file, k]);
  return (
    <section>
      <header className="graphBar">
        <button className="mode" onClick={leave}>
          <ArrowLeft />
          Graph
        </button>
        {k < 0 ? (
          <>
            <b>Flows · {basename(file)}</b>
            <div className="grow" />
            <small>
              {patch === undefined
                ? "Reading diff…"
                : patch.startsWith("Patch unavailable")
                  ? "Patch unavailable"
                  : edited.length + " edited / " + entries.length}
            </small>
          </>
        ) : (
          <>
            <button className="mode" onClick={() => inspect(-1)}>
              All flows
            </button>
            <b>
              {functions[k].name} · L{functions[k].line}
            </b>
            {edited.filter((e) => e.k >= 0 && e.k !== k).length > 0 && (
              <button
                className="mode"
                onClick={() => {
                  const order = edited.filter((e) => e.k >= 0);
                  inspect(
                    order[
                      (order.findIndex((e) => e.k === k) + 1) % order.length
                    ].k,
                  );
                }}
              >
                Next edited flow →
              </button>
            )}
          </>
        )}
        {graph &&
          (graph.changes.length ? (
            <button
              className="mode"
              title="Zoom to next changed step"
              onClick={() => {
                const next = (cursor + 1) % graph.changes.length;
                const id = graph.changes[next];
                const pos = graph.nodes.find(
                  (n) => n.id === String(id),
                )!.position;
                flow.setCenter(pos.x + 113, pos.y + 29, {
                  zoom: 1.35,
                  duration: 260,
                });
                setCursor(next);
                go(graph.anchors.get(id) ?? data!.steps[id].line);
              }}
            >
              <strong className="stepStats">
                <span>+{graph.added}</span> <b>−{graph.removed}</b>
              </strong>{" "}
              {cursor < 0
                ? graph.changes.length + " changed"
                : cursor + 1 + " / " + graph.changes.length}{" "}
              · Next ↓
            </button>
          ) : (
            <small>
              {data?.patch.startsWith("Patch unavailable")
                ? "Patch unavailable"
                : "No mapped changes"}
            </small>
          ))}
      </header>
      {k < 0 ? (
        <div className="flowList">
          <input
            type="search"
            aria-label="Filter flows"
            placeholder="Filter by function or signature"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          {!visible.length && <p>No matching flows</p>}
          {visible.map(
            ({ k: i, symbol, volume, added, removed, sample, offset }, j) => (
              <div key={i + "-" + symbol.line}>
                {(j === 0 || !!volume !== !!visible[j - 1].volume) && (
                  <h3>
                    {volume
                      ? "Edited flows"
                      : (!patch && file.stats) ||
                          patch?.startsWith("Patch unavailable")
                        ? "Functions"
                        : "No mapped edits"}
                  </h3>
                )}
                <button
                  className={"flowEntry " + (volume ? "edited" : "")}
                  title={symbol.signature}
                  onClick={() => (i < 0 ? go(-offset) : inspect(i))}
                >
                  <div>
                    <b>{symbol.name}</b>{" "}
                    <small>
                      {i < 0
                        ? "Removed · Diff"
                        : file.status === "Deleted"
                          ? "Deleted file"
                          : "L" + symbol.line}
                    </small>
                    {volume > 0 && (
                      <strong className="stepStats">
                        <span>+{added}</span> <b>−{removed}</b>
                      </strong>
                    )}
                  </div>
                  <code>{symbol.signature}</code>
                  {sample && (
                    <code className={added ? "add" : "del"}>{sample}</code>
                  )}
                  {line >= symbol.line &&
                    line <= (symbol.end ?? 0) &&
                    i >= 0 && <small>Current source location</small>}
                </button>
              </div>
            ),
          )}
        </div>
      ) : (
        <div className="canvas">
          {graph ? (
            <ReactFlow
              key={k}
              {...graph}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={{ maxZoom: 1.15 }}
              nodesDraggable={false}
              nodesConnectable={false}
              minZoom={0.05}
              onNodeClick={(_, n) => {
                const l = graph.anchors.get(+n.id) ?? data!.steps[+n.id].line;
                if (l) go(l);
              }}
            />
          ) : (
            <p>
              {data === undefined
                ? "Tracing function…"
                : data?.error || "Flow unavailable"}
            </p>
          )}
          <div className="legend">
            Approximate flow · Select a step to inspect source
          </div>
          <div className="tools">
            <button title="Zoom out" onClick={() => flow.zoomOut()}>
              <Minus />
            </button>
            <button title="Zoom in" onClick={() => flow.zoomIn()}>
              <Plus />
            </button>
            <button
              title="Fit flow"
              onClick={() => flow.fitView({ maxZoom: 1.15 })}
            >
              <Maximize />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
// This page serves one immutable Git comparison. Bound the cache by card
// count and retain only the excerpt the card can actually display.
const previews = new Map<number, ReturnType<typeof changedLines>>();
function Preview({
  id,
  open,
}: {
  id: number;
  open: (i: number, line?: number) => void;
}) {
  const [rows, setRows] = useState(() => previews.get(id));
  const spot = useRef<HTMLElement>(null);
  useEffect(() => {
    if (previews.has(id)) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        fetch(api + "/file/" + id, { signal: controller.signal })
          .then((r) => r.json())
          .then((data) => {
            if (controller.signal.aborted) return;
            const excerpt = changedLines(data.patch).slice(0, 101);
            if (previews.size >= 64)
              previews.delete(previews.keys().next().value!);
            previews.set(id, excerpt);
            setRows(excerpt);
          })
          .catch(() => {
            if (!controller.signal.aborted) setRows([]);
          });
      },
      { rootMargin: "140px" },
    );
    if (spot.current) observer.observe(spot.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [id]);
  if (!rows) return <small ref={spot}>Loading changes…</small>;
  return (
    <div className="snippet nowheel" onDoubleClick={(e) => e.stopPropagation()}>
      {rows.slice(0, 100).map((r, k) => (
        <button
          key={k}
          className={r.sign === "+" ? "add" : "del"}
          title={r.text}
          onClick={(e) => {
            e.stopPropagation();
            open(id, -r.offset);
          }}
        >
          <span>{r.line}</span>
          <code>
            {r.sign} {r.text}
          </code>
        </button>
      ))}
      {rows.length > 100 && <small>Showing the first 100 edits</small>}
      {!rows.length && <small>No text edits</small>}
    </div>
  );
}
function FileCard({
  i,
  f,
  zoom,
  open,
}: {
  i: number;
  f: FileInfo;
  zoom: number;
  open: (id: number, line?: number) => void;
}) {
  const detail = zoom > 1.17,
    close = zoom > 1.55;
  return (
    <div
      title={f.path}
      className={
        "card " + f.status + (basename(f).length > 18 ? " longName" : "")
      }
    >
      <Signals files={[f]} />
      <div className="cardFile">
        <span className="refCode">{refCode(i)}</span>
        <b className="grow">{basename(f)}</b>
        <u title={f.status} />
      </div>
      {!detail && (
        <div className="row">
          {icons(f)}
          <div className="grow">
            <span>
              {f.symbols.some((s) => s.kind === "Class") ? title(f) : kind(f)}
            </span>
            <div>
              {f.path.split("/").slice(0, -1).join("/") || "Repository root"}
            </div>
          </div>
        </div>
      )}
      {!detail && (
        <div className="cardTotals">
          {f.stats ? <Delta file={f} /> : <small>Unchanged</small>}
        </div>
      )}
      {detail && close && f.stats ? (
        <Preview id={i} open={(id, l) => open(id, l)} />
      ) : (
        detail && (
          <div className="symbols nowheel">
            {f.symbols.map((s) => (
              <button
                key={s.line + s.name}
                title={s.signature}
                onClick={(e) => {
                  e.stopPropagation();
                  open(i, s.line);
                }}
              >
                {s.name} <span>L{s.line}</span>
              </button>
            ))}
            {!f.symbols.length && basename(f)}
          </div>
        )
      )}
    </div>
  );
}
function Graph({
  files,
  links,
  ids,
  select,
  open,
  depth,
  setDepth,
  context,
  toggleContext,
  hover,
  setHover,
  focusOn,
  overview,
  canOverview,
  returnCluster,
}: {
  files: FileInfo[];
  links: ReturnType<typeof index>;
  ids: Set<number>;
  select: number;
  open: (i: number, line?: number) => void;
  depth: number;
  setDepth: (n: number) => void;
  context: boolean;
  toggleContext: () => void;
  hover: number | null;
  setHover: (i: number | null) => void;
  focusOn: () => void;
  overview: () => void;
  canOverview: boolean;
  returnCluster?: () => void;
}) {
  const flow = useReactFlow();

  const handler = useRef(open);
  handler.current = open;
  const camera = useCamera();
  const [zoom, setZoom] = useState(camera.initial?.zoom ?? 1);
  const pointer = useGraphHover(setHover);
  const lastClick = useRef({ id: "", time: 0 });
  const compact = zoom < 0.49 ? 2 : zoom < 0.85 ? 1 : 0;
  const detail = zoom > 1.17;
  const close = zoom > 1.55;
  const aspect = useStore(
    (s) => s.width / Math.max(1, s.height - Math.min(160, s.height * 0.4)),
  );
  const { g, edges, horizontal } = useMemo(() => {
    const routes = connections(ids, links);
    function arrange(rankdir: "TB" | "LR") {
      const g = new dagre.graphlib.Graph()
        .setGraph({ nodesep: 36, ranksep: 62, edgesep: 24, rankdir })
        .setDefaultEdgeLabel(() => ({}));
      for (const i of ids) g.setNode(String(i), { width: 226, height: 134 });
      for (const { from, to, labels } of routes) {
        const text = labels.length > 1 ? labels.length + " links" : labels[0];
        const caption = text.length > 21 ? text.slice(0, 20) + "…" : text;
        g.setEdge(String(from), String(to), {
          width: caption.length * 7.5 + 14,
          height: 22,
          labelpos: "c",
          label: caption,
        });
      }
      dagre.layout(g);
      return g;
    }
    const top = arrange("TB");
    const size = (graph: typeof top) =>
      Math.max(graph.graph().width! / aspect, graph.graph().height!);
    const across =
      aspect > 0 && top.graph().width! > top.graph().height! * aspect
        ? arrange("LR")
        : null;
    const g = across && size(across) < size(top) * 0.9 ? across : top;
    const horizontal = g === across;
    const edges = routes.map(({ from, to, labels }) => {
      const route = g.edge(String(from), String(to));
      return {
        id: from + "-" + to,
        type: "routed",
        source: String(from),
        target: String(to),
        data: { points: route.points, x: route.x, y: route.y },
        label: route.label,
        ariaLabel: labels.join(", "),
        style: { stroke: "#73869f", strokeWidth: weight(labels.length) },
        markerEnd: { type: MarkerType.ArrowClosed, color: "#93a9c1" },
      };
    });
    return { g, edges, horizontal };
  }, [ids, links, aspect]);
  const nodes = useMemo(
    () =>
      [...ids].map((i) => {
        const f = files[i],
          pos = g.node(String(i));
        return {
          id: String(i),
          position: { x: pos.x - 113, y: pos.y - 67 },
          sourcePosition: horizontal ? Position.Right : Position.Bottom,
          targetPosition: horizontal ? Position.Left : Position.Top,
          data: {
            label: compact ? (
              <SummaryCard
                f={f}
                count={1}
                stats={summarize([f], [0])}
                tiny={compact === 2}
              />
            ) : (
              <FileCard
                i={i}
                f={f}
                zoom={close ? 2 : detail ? 1.3 : 1}
                open={(id, l) => handler.current(id, l)}
              />
            ),
          },
        };
      }),
    [ids, detail, close, files, g, horizontal, compact],
  );
  const impact = useMemo(
    () =>
      hover === null
        ? new Set<number>()
        : dependents(
            hover,
            edges.map((e) => ({
              a: +e.source,
              b: +e.target,
              label: e.ariaLabel,
            })),
          ),
    [hover, edges],
  );
  const markedNodes = useMemo(
    () =>
      nodes.map((node) => {
        const selected = +node.id === select;
        const linked = +node.id === hover;
        if (!selected && !linked && !impact.has(+node.id)) return node;
        return {
          ...node,
          className: [
            impact.has(+node.id) && "affected",
            selected && "currentFile",
            linked && "linkedFile",
          ]
            .filter(Boolean)
            .join(" "),
        };
      }),
    [nodes, select, hover, impact],
  );
  const active = hover !== null && ids.has(hover) ? hover : select;
  const styled = edges.map((e) => {
    const near = +e.source === active || +e.target === active;
    const tint = edgeTint(e.ariaLabel);
    const traced = impact.has(+e.source) && impact.has(+e.target);
    return {
      ...e,
      label: near || edges.length < 7 ? e.label : undefined,
      style: {
        stroke: tint ?? (near ? "#5ad5bc" : traced ? "#8bcaff" : "#70839b"),
        strokeWidth: e.style.strokeWidth + (near || tint ? 0.65 : 0),
        opacity: near || traced || tint ? 1 : 0.55,
      },
      zIndex: near ? 1 : 0,
    };
  });
  const canvas = useRef<HTMLDivElement>(null);
  const stop = useRef(focusStop());
  const [atStop, markStop] = useState(false);
  function fitted() {
    const el = canvas.current!;
    const bounds = flow.getNodesBounds(flow.getNodes());
    // Reserve room for the floating legend and the controls below.
    const inset = Math.min(80, el.clientHeight * 0.2);
    const v = getViewportForBounds(
      bounds,
      el.clientWidth,
      el.clientHeight - inset * 2,
      0.03,
      1.08,
      0.12,
    );
    return { ...v, y: v.y + inset };
  }
  const fit = (duration = 200) => flow.setViewport(fitted(), { duration });
  function zoomOut(pixels: number) {
    if (!returnCluster) return false;
    const target = fitted(),
      current = flow.getViewport();
    if (current.zoom * Math.pow(2, -pixels * 0.002) > target.zoom * 1.005)
      return false;
    if (
      Math.abs(current.zoom - target.zoom) > 0.005 ||
      Math.abs(current.x - target.x) > 2 ||
      Math.abs(current.y - target.y) > 2
    ) {
      stop.current.reset();
      fit(0);
    }
    markStop(true);
    if (stop.current.push(performance.now(), pixels)) returnCluster();
    return true;
  }
  function reveal(id: number, force = false, bound = true) {
    const node = flow.getNode(String(id)),
      el = canvas.current;
    if (!node || !el) return;
    const { x, y, zoom: z } = flow.getViewport();
    const { x: left, y: top } = node.position;
    const width = el.clientWidth,
      height = el.querySelector(".react-flow")!.clientHeight;
    const h = node.measured?.height ?? 86;
    if (
      force ||
      left * z + x < 0 ||
      (left + 226) * z + x > width ||
      top * z + y < 0 ||
      (top + h) * z + y > height
    ) {
      const zoom = Math.max(0.84, z);
      const bounds = flow.getNodesBounds(flow.getNodes());
      // Keep space for adjacent ranks when focusing near the edge of a large graph.
      function clamp(
        value: number,
        origin: number,
        size: number,
        screen: number,
      ) {
        if (!bound) return value;
        const half = (screen / 2 - 24) / zoom;
        if (size < 2 * half) return origin + size / 2;
        return Math.max(origin + half, Math.min(origin + size - half, value));
      }
      flow.setCenter(
        clamp(left + 113, bounds.x, bounds.width, width),
        clamp(top + h / 2, bounds.y, bounds.height, height),
        { zoom, duration: 180 },
      );
    }
  }
  const original = useRef(ids);
  useEffect(() => {
    stop.current.reset();
    markStop(false);
    if (camera.initial && original.current === ids) return;
    const t = setTimeout(() => fit(0), 70);
    return () => clearTimeout(t);
  }, [ids, aspect]);
  const lastSelect = useRef(select);
  useEffect(() => {
    if (lastSelect.current === select) return;
    lastSelect.current = select;
    const t = setTimeout(() => reveal(select), 285);
    return () => clearTimeout(t);
  }, [select]);
  const hidden = new Set(
    links[select].flatMap((e) => [e.from, e.to]).filter((i) => !ids.has(i)),
  ).size;
  return (
    <section>
      <header className="graphBar">
        <Network />
        <button className="mode" disabled={!canOverview} onClick={overview}>
          Overview
        </button>
        {returnCluster && (
          <button className="mode" onClick={returnCluster}>
            Cluster · {ids.size} shown
          </button>
        )}
        <span className="mode" aria-current="true">
          Focus
        </span>
        <div className="grow" />
        <button
          className="mode"
          aria-label="Show unchanged neighbors"
          aria-pressed={context}
          onClick={toggleContext}
          title="Include nearby unchanged files"
        >
          {context ? "✓ Context" : "＋ Context"}
        </button>
        <select
          aria-label="Graph depth"
          value={depth}
          onChange={(e) => setDepth(+e.target.value)}
        >
          {[1, 2, 3, 4].map((d) => (
            <option key={d} value={d}>
              {d} hop{d > 1 ? "s" : ""}
            </option>
          ))}
        </select>
      </header>
      <div
        className="canvas"
        ref={canvas}
        onWheelCapture={(e) => {
          if ((e.target as HTMLElement).closest(".nowheel,.tools")) return;
          if (e.deltaY < 0) {
            stop.current.reset();
            markStop(false);
            return;
          }
          if (!e.deltaY) return;
          const pixels =
            e.deltaY *
            (e.deltaMode === 1 ? 25 : e.deltaMode === 2 ? 500 : 1) *
            (e.ctrlKey ? 10 : 1);
          if (zoomOut(pixels)) e.stopPropagation();
        }}
        onDoubleClickCapture={() => {
          const { id, time } = lastClick.current;
          if (!id || performance.now() - time > 650) return;

          requestAnimationFrame(() => {
            const target = flow.getNode(id);
            if (target)
              flow.setCenter(target.position.x + 113, target.position.y + 76, {
                zoom: flow.getZoom() > 1.17 ? 1.84 : 1.35,
                duration: 320,
              });
          });
        }}
      >
        <ReactFlow
          nodes={markedNodes}
          edges={styled}
          edgeTypes={edgeTypes}
          onMoveStart={pointer.onMoveStart}
          onMoveEnd={pointer.onMoveEnd}
          onNodeMouseEnter={(e, n) => pointer.hover(+n.id, e.currentTarget)}
          onNodeMouseLeave={() => pointer.hover(null)}
          minZoom={0.03}
          maxZoom={3.2}
          nodesConnectable={false}
          nodesDraggable={false}
          zoomOnDoubleClick={false}
          onMove={(_, v) => {
            camera.save(v);
            setZoom(v.zoom);
            if (
              v.zoom > zoom + 0.001 &&
              canvas.current &&
              v.zoom > fitted().zoom + 0.005
            ) {
              markStop(false);
              stop.current.reset();
            }
          }}
          onNodeClick={(_, n) => {
            lastClick.current = { id: n.id, time: performance.now() };
            open(+n.id);
          }}
          defaultViewport={camera.initial}
          fitView={!camera.initial}
          fitViewOptions={{ maxZoom: 1.1 }}
        >
          <Background gap={20} size={1} color="#354051" />
        </ReactFlow>
        {!atStop && (hover !== null || compact !== 0) ? (
          <div className="pathHint localPath">{files[active].path}</div>
        ) : (
          <div className="legend">
            {atStop
              ? "Full neighborhood · Scroll out again for cluster"
              : ["Modified", "Added", "Deleted", "Unchanged"].map((s) => (
                  <span className={s} key={s}>
                    <u />
                    {s}
                  </span>
                ))}
          </div>
        )}
        <div className="tools">
          <button
            title="Zoom out"
            onClick={() => {
              if (!zoomOut(132)) flow.zoomOut({ duration: 180 });
            }}
          >
            <Minus />
          </button>
          <ZoomBar zoom={zoom} />
          <button
            title="Zoom in to symbols"
            onClick={() => flow.zoomIn({ duration: 220 })}
          >
            <Plus />
          </button>
          <button title="Fit graph" onClick={() => fit()}>
            <Maximize />
          </button>
        </div>
        <button
          className="focus"
          onClick={() => {
            if (hidden && !context) focusOn();
            else reveal(select, true, false);
          }}
          title="Explore the selected file and nearby dependencies"
        >
          {hidden && !context ? "+ " + hidden + " nearby" : "Center selected"}
        </button>
      </div>
    </section>
  );
}
function Code({
  flowJump,
  file,
  id,
  line,
  source,
  openDiff,
  inline,
}: {
  file: FileInfo;
  id: number;
  line: number;
  source: boolean;
  flowJump: number;
  inline: boolean;
  openDiff: (offset: number) => void;
}) {
  const [data, set] = useState<{ source: string; patch: string }>(),
    [scroll, move] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch(api + "/file/" + id)
      .then((r) => r.json())
      .then(set);
  }, [id]);
  const rows = useMemo(() => {
    let n = 1,
      old = 1;
    if (!data) return [];
    if (source && inline) return flowSource(data.source, data.patch);
    if (source)
      return data.source
        .split("\n")
        .map((text) => ({ text, n: n++, old: 0, mark: " " }));
    const start = data.patch.indexOf("\n@@ ");
    if (start < 0)
      return data.patch
        .split("\n")
        .map((text) => ({ text, n: 0, old: 0, mark: " " }));
    return data.patch
      .slice(start + 1)
      .trimEnd()
      .split("\n")
      .map((t) => {
        const m = t.match(/^@@ -(\d+).*?\+(\d+)/);
        if (m) {
          old = +m[1];
          n = +m[2];
          return { text: t, mark: "@", n: 0, old: 0 };
        }
        return {
          text: t.slice(1),
          mark: t[0],
          n: t[0] === "-" ? 0 : n++,
          old: t[0] === "+" ? 0 : old++,
        };
      });
  }, [source, data, inline]);
  const marks = useMemo(
    () =>
      source && !inline && data
        ? sourceMarks(data.patch, file.status === "Deleted", rows.length)
        : undefined,
    [data, source, file, rows, inline],
  );
  useEffect(() => {
    if (!box.current) return;
    let target = Math.abs(line);
    if (source && line < 0 && marks) {
      for (const [n, mark] of marks)
        if (mark.offset === -line) {
          target = n;
          break;
        }
    }
    if (source && inline) {
      let index = rows.findIndex((r) =>
        line < 0 ? "offset" in r && r.offset === -line : r.n === line,
      );
      if (index >= 0) {
        const limit = Math.max(
          0,
          index - Math.max(0, Math.floor(box.current.clientHeight / 23) - 5),
        );
        while (index > limit && rows[index - 1].mark === "-" && line > 0)
          index--;
        target = index + 1;
      }
    }
    box.current.scrollTop = Math.max(0, (target - 3) * 23);
  }, [line, source, data, marks, inline, rows, flowJump]);
  const hints = useMemo(() => {
    const signals = new Map<number, string>();
    let h = -1,
      lines: string[] = [];
    if (!source)
      rows.forEach((row, i) => {
        if (row.mark === "@") {
          if (h >= 0) signals.set(h, hint(file.path, lines));
          h = i;
          lines = [];
        } else if (row.mark === "+" || row.mark === "-") lines.push(row.text);
      });
    if (h >= 0) signals.set(h, hint(file.path, lines));
    return signals;
  }, [source, rows, file]);
  const stops = Array.from(hints.keys());
  function step(dir: number) {
    const el = box.current;
    if (!el) return;
    const at = Math.round(el.scrollTop / 23);
    const target =
      dir === 1
        ? (stops.find((i) => i > at) ?? stops[0])
        : ([...stops].reverse().find((i) => i < at) ?? stops.at(-1));
    if (target !== undefined) el.scrollTop = target * 23;
  }
  const start = Math.max(0, Math.floor(scroll / 23) - 5);
  return (
    <>
      {stops.length > 1 && (
        <div className="hunks">
          <button title="Previous hunk" onClick={() => step(-1)}>
            ↑
          </button>
          {stops.filter((i) => i <= Math.round(scroll / 23)).length || 1} /{" "}
          {stops.length} hunks
          <button title="Next hunk" onClick={() => step(1)}>
            ↓
          </button>
        </div>
      )}
      <div
        ref={box}
        className="code"
        onScroll={(e) => move(e.currentTarget.scrollTop)}
      >
        {!data ? (
          "Loading…"
        ) : (
          <div style={{ height: rows.length * 23, paddingTop: start * 23 }}>
            {rows.slice(start, start + 100).map((r, k) => {
              const edit =
                inline &&
                source &&
                "offset" in r &&
                typeof r.offset === "number"
                  ? {
                      offset: r.offset,
                      sign: r.mark,
                      title: "Open diff",
                      gap: false,
                    }
                  : marks?.get(r.n);
              return (
                <div
                  key={start + k}
                  className={
                    "loc " +
                    (edit
                      ? edit.gap
                        ? "removedGap "
                        : edit.sign === "~"
                          ? "modified "
                          : edit.sign === "+"
                            ? "add "
                            : "del "
                      : "") +
                    (source && line === r.n && edit ? "jumped " : "") +
                    (!source && line < 0 && -line === start + k
                      ? "jumped "
                      : "") +
                    (r.mark === "+"
                      ? "add"
                      : r.mark === "-"
                        ? "del"
                        : r.mark === "@"
                          ? "hunk"
                          : source && !edit && line === r.n
                            ? "highlight"
                            : "")
                  }
                >
                  {hints.get(start + k) && (
                    <b
                      className="hint"
                      title="Possible change type inferred from words in this hunk"
                    >
                      {hints.get(start + k)}
                    </b>
                  )}
                  {!source && <span>{r.old || ""}</span>}
                  <span>{r.n || (inline && source ? r.old : "")}</span>
                  {edit ? (
                    <button
                      className="sourceMark"
                      title={edit.title}
                      aria-label={edit.title + " L" + r.n}
                      onClick={() => openDiff(edit.offset)}
                    >
                      {edit.sign}
                    </button>
                  ) : (
                    <strong>{r.mark === "@" ? "" : r.mark}</strong>
                  )}
                  <code
                    dangerouslySetInnerHTML={{
                      __html: hl.highlight(r.text, {
                        language: file.path.endsWith(".py") ? "python" : "cpp",
                      }).value,
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
function Interfaces({
  file,
  go,
}: {
  file: FileInfo;
  go: (line: number) => void;
}) {
  const before = file.status === "Deleted" ? file.symbols : file.before;
  const after = file.status === "Deleted" ? [] : file.symbols;
  const prior = new Map(before.map((s) => [s.name, s]));
  const names = new Set(after.map((s) => s.name));
  const rows = [
    ...after.filter((s) => prior.get(s.name)?.signature !== s.signature),
    ...before.filter((s) => !names.has(s.name)),
  ];
  if (!rows.length || !file.stats) return null;
  return (
    <details className="contracts" open={msg(file)}>
      <summary>
        <ChevronDown />
        <Box />
        {msg(file) ? "Field changes" : "Signature changes"}{" "}
        <span className="badge">{rows.length}</span>
      </summary>
      {rows.map((s, k) => {
        const prev = prior.get(s.name),
          removed = !names.has(s.name);
        return (
          <button
            key={k}
            disabled={removed && file.status !== "Deleted"}
            onClick={() => go(s.line)}
            title={s.signature}
          >
            {removed ? <i>−</i> : prev ? "~" : <em>+</em>} <b>{s.name}</b>
            <code>
              {prev && <i>{prev.signature}</i>}
              {prev && !removed ? " → " : ""}
              {!removed && <em>{s.signature}</em>}
            </code>
          </button>
        );
      })}
    </details>
  );
}
const noFiles = new Set<number>();
function App({ review }: { review: Review }) {
  const { files, repo, range, base, head } = review;
  const allLinks = useMemo(() => index(files), [files]);
  const [hideTests, setHideTests] = useState(false);
  const tests = useMemo(
    () => new Set(files.flatMap((f, i) => (testPath.test(f.path) ? [i] : []))),
    [files],
  );
  const allChanges = useMemo(
    () => files.map((f, i) => (f.stats ? i : -1)).filter((i) => i >= 0),
    [files],
  );
  const filtered = useMemo(
    () => ({
      changes: allChanges.filter((i) => !tests.has(i)),
      links: allLinks.map((edges) =>
        edges.filter((e) => !tests.has(e.from) && !tests.has(e.to)),
      ),
    }),
    [allChanges, allLinks, tests],
  );
  const { changes, links } = hideTests
    ? filtered
    : { changes: allChanges, links: allLinks };
  const emptyReview = hideTests && !changes.length && allChanges.length > 0;
  const initial =
    changes.find((i) => msg(files[i]) && links[i].length) ??
    changes.find((i) => links[i].length) ??
    changes[0] ??
    0;
  const [sel, pick] = useState(initial),
    [focus, center] = useState(initial),
    [line, jump] = useState(0),
    [source, mode] = useState(false),
    [wide, expand] = useState(false),
    [side, toggle] = useState(window.innerWidth > 1000),
    [search, query] = useState<string | null>(null),
    [help, show] = useState(false),
    [epoch, bump] = useState(0);
  const [cluster, setCluster] = useState<Cluster | null>(null),
    [mapping, mapCluster] = useState(false);
  const [overview, setOverview] = useState(changes.length > 1);
  const [context, showContext] = useState(false),
    [depth, changeDepth] = useState(4),
    [hover, setHover] = useState<number | null>(null);
  const current = overview || !mapping ? null : cluster;
  const scoped = overview ? null : cluster;
  const scope = scoped?.members ?? changes;
  const members = useMemo(() => new Set(scope), [scope]);
  const priorLinks = useMemo(() => index(atBase(files)), [files]);
  const graphLinks = useMemo(
    () => diffLinks(priorLinks, links, hideTests ? tests : noFiles),
    [priorLinks, links, hideTests, tests],
  );
  const focusLinks = useMemo(() => {
    if (!context || overview || current) return graphLinks;
    return diffLinks(
      index(atBase(files), true),
      index(files, true),
      hideTests ? tests : noFiles,
    );
  }, [context, overview, current, graphLinks, files, hideTests, tests]);
  const ids = useMemo(
    () =>
      current
        ? members
        : neighborhood(files, focusLinks, focus, depth, context),
    [files, focusLinks, focus, depth, context, current, members],
  );
  const key = "paths:" + base + head;
  const [done, mark] = useState<number[]>(() => {
    const paths = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    return allChanges.filter((i) => paths.has(files[i].path));
  });
  const [stars, setStars] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem("stars:" + key) || "[]"),
  );
  const saved = changes.filter((i) => stars.includes(files[i].path));
  function bookmark() {
    const path = files[sel].path,
      next = stars.includes(path)
        ? stars.filter((p) => p !== path)
        : [...stars, path];
    setStars(next);
    localStorage.setItem("stars:" + key, JSON.stringify(next));
  }
  const f = files[sel];
  const [flowJump, repeatJump] = useState(0);
  const [proposal, loadProposal] = useState<ReviewQuestion[]>();
  const [checked, setChecked] = useState(new Set<number>());
  function toggleCheck(k: number) {
    setChecked((old) => {
      const next = new Set(old);
      if (!next.delete(k)) next.add(k);
      return next;
    });
  }
  const [questionView, updateQuestions] = useState({ query: "", page: 0 });
  const [symbolScope, setSymbolScope] = useState({
    all: false,
    helpers: false,
  });
  const [lens, setLens] = useState("");
  const [behavior, setBehavior] = useState(false);
  const [questions, showQuestions] = useState(false);
  const [tracing, trace] = useState(false);
  const visibleDone = hideTests ? done.filter((i) => !tests.has(i)) : done;

  const affected = useMemo(
    () =>
      consumers(files, priorLinks, allLinks, sel).filter(
        ([i]) => !hideTests || !tests.has(i),
      ),
    [files, priorLinks, allLinks, sel, hideTests, tests],
  );
  const risks = useMemo(
    () => impact(files, sel).filter((r) => !hideTests || !tests.has(r.file)),
    [files, sel, hideTests, tests],
  );
  function toggleTests() {
    remember();
    const hiding = !hideTests;
    setHideTests(hiding);
    updateQuestions({ query: "", page: 0 });
    setHover(null);
    const next = hiding ? filtered : { changes: allChanges, links: allLinks };
    let target = sel;
    if (hiding) {
      if (tests.has(sel)) {
        target =
          cluster?.members.find((i) => !tests.has(i)) ??
          next.changes[0] ??
          files.findIndex((_, i) => !tests.has(i));
        if (target < 0) target = sel;
        pick(target);
        jump(0);
        mode(false);
        trace(false);
      }
    }
    if (hiding && tests.has(focus)) center(target);
    if (cluster) {
      const { groups } = clusters(next.changes, next.links);
      const k = groups.findIndex((g) => g.includes(target));
      setCluster(k < 0 ? null : { members: groups[k], number: k + 1 });
      if (k < 0) {
        mapCluster(false);
        center(target);
        if (current) setOverview(true);
      }
    }
  }
  function open(i: number, l = 0, recenter = false) {
    if (window.innerWidth <= 1000) toggle(false);
    showQuestions(false);
    trace(false);
    if (sel !== i || l !== line || overview || current || tracing || questions)
      remember();
    pick(i);
    jump(l);
    mode(!files[i].stats || l > 0);
    query(null);
    if (cluster && !cluster.members.includes(i)) {
      mapCluster(false);
      setCluster(null);
      center(i);
    }
    if (recenter && !ids.has(i)) center(i);
    if (!files[i].stats) setOverview(false);
    setHover(null);
    fold((prev) => {
      const next = new Map(prev);
      for (const path of prev.keys())
        if (files[i].path.startsWith(path + "/")) next.delete(path);
      return next;
    });
  }
  function focusFile(i: number, l = 0) {
    open(i, l);
    center(i);
    mapCluster(false);
    setOverview(false);
    if (!cluster?.members.includes(i)) {
      const { groups } = clusters(changes, links);
      const k = groups.findIndex((group) => group.includes(i));
      setCluster(k < 0 ? null : { members: groups[k], number: k + 1 });
    }
  }
  function reviewed() {
    if (emptyReview || !f.stats) return;
    const d = done.includes(sel)
      ? done.filter((i) => i !== sel)
      : [...done, sel];
    saveMarks(d);
  }
  function saveMarks(d: number[]) {
    mark(d);
    localStorage.setItem(key, JSON.stringify(d.map((i) => files[i].path)));
  }
  const cameras = useRef(new Map<string, Camera>());
  const route =
    Number(hideTests) +
    ":" +
    (questions
      ? "questions"
      : behavior
        ? "behavior" + Number(symbolScope.all) + Number(symbolScope.helpers)
        : overview
          ? "all"
          : current
            ? "cluster" + current.number
            : "focus" + [focus, depth, context]);
  if (!cameras.current.has(route)) cameras.current.set(route, {});
  const camera = cameras.current.get(route)!;
  function snapshot() {
    return {
      sel,
      focus,
      line,
      source,
      cluster,
      mapping,
      overview,
      context,
      depth,
      tracing,
      questions,
      behavior,
      symbolScope,
      questionView,

      hideTests,
      wide,
      route,
      view: camera.view,
    };
  }
  type Visit = ReturnType<typeof snapshot>;
  const [history, push] = useState<Visit[]>([]),
    [future, forward] = useState<Visit[]>([]);
  function remember() {
    const visit = snapshot();
    push((h) => [...h.slice(-99), visit]);
    forward([]);
  }
  function back(next = false) {
    const stack = next ? future : history,
      v = stack.at(-1);
    if (!v) return;
    const here = snapshot();
    (next ? forward : push)(stack.slice(0, -1));
    (next ? push : forward)((h) => [...h, here]);
    cameras.current.set(v.route, { view: v.view });
    bump((n) => n + 1);
    pick(v.sel);
    center(v.focus);
    jump(v.line);
    mode(v.source);
    setCluster(v.cluster);
    mapCluster(v.mapping);
    setOverview(v.overview);
    showContext(v.context);
    changeDepth(v.depth);
    trace(v.tracing);
    setSymbolScope(v.symbolScope);
    setBehavior(v.behavior);
    showQuestions(v.questions);
    updateQuestions(v.questionView);

    setHideTests(v.hideTests);
    expand(v.wide);
    setHover(null);
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement && e.key !== "Escape") return;
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        query("");
        return;
      }
      if (e.key === "Escape") {
        query(null);
        show(false);
        expand(false);
        return;
      }
      if (search !== null || help || e.ctrlKey || e.metaKey) return;
      if (e.altKey && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        back(e.key === "ArrowRight");
        return;
      }
      if (e.key === "r") reviewed();
      if (e.key === "n") nextReview();
      if (e.key === "?") show(true);
      if (e.key === "o" && changes.length) {
        setBehavior(false);
        showQuestions(false);
        trace(false);
        setOverview(!overview);
        expand(false);
      }
      if (e.key === "f") {
        setBehavior(false);
        showQuestions(false);
        trace(false);
        center(sel);
        mapCluster(false);
        setOverview(false);
      }
      if (e.key === "j" || e.key === "k") {
        const queue = ranked ? order.map((r) => r.i) : scope;
        const n = queue.length;
        if (n)
          open(
            queue[(queue.indexOf(sel) + (e.key === "j" ? 1 : -1) + n) % n],
            0,
            true,
          );
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  const [ranked, rank] = useState(false);
  const order = useMemo(
    () =>
      scope
        .map((i) => priority(files, links, i))
        .sort((a, b) => b.rank - a.rank || b.reach - a.reach || a.i - b.i),
    [scope, files, links],
  );
  function nextReview() {
    const queue = ranked ? order.map((r) => r.i) : scope;
    const start = queue.indexOf(sel) + 1;
    const next = [
      ...queue.slice(start),
      ...queue.slice(0, start),
      ...changes,
    ].find((i) => i !== sel && !done.includes(i));
    if (f.stats && !done.includes(sel)) reviewed();
    if (next !== undefined) focusFile(next);
  }
  const [allFiles, setAll] = useState(false);
  const [collapsed, fold] = useState(new Map<string, boolean>());
  useEffect(() => {
    document
      .querySelector("aside .selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [sel, side, allFiles, current, ranked]);
  const root = useMemo(() => {
    type Directory = { dirs: Map<string, Directory>; ids: number[] };
    const empty = (): Directory => ({ dirs: new Map(), ids: [] });
    const tree = empty();
    function directory(parts: string[]) {
      let d = tree;
      for (const part of parts) {
        if (!d.dirs.has(part)) d.dirs.set(part, empty());
        d = d.dirs.get(part)!;
      }
      return d;
    }
    for (const [path, m] of Object.entries(review.modules)) {
      if (allFiles || (!scoped && (m.base !== m.head || !m.available)))
        directory(path.split("/"));
    }
    files.forEach((file, i) => {
      if (hideTests && tests.has(i)) return;
      if (allFiles || (file.stats && members.has(i)) || ids.has(i))
        directory(file.path.split("/").slice(0, -1)).ids.push(i);
    });
    return tree;
  }, [files, allFiles, review.modules, ids, scoped, members, hideTests, tests]);
  function renderTree(dir: typeof root, prefix = ""): React.ReactNode {
    return (
      <>
        {[...dir.dirs]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, child]) => {
            const path = prefix + name;
            const mod = Object.hasOwn(review.modules, path)
              ? review.modules[path]
              : undefined;
            const expanded = !(
              collapsed.get(path) ??
              (allFiles &&
                files.length > 1000 &&
                !f.path.startsWith(path + "/"))
            );
            const pins = mod
              ? [
                  mod.base?.slice(0, 8) ?? "absent",
                  mod.head?.slice(0, 8) ?? "absent",
                ].join(" → ")
              : "";
            return (
              <div key={path} className="directory">
                <button
                  className="folder"
                  aria-expanded={expanded}
                  title={mod ? path + " · " + pins : path}
                  onClick={() => {
                    const next = new Map(collapsed);
                    next.set(path, expanded);
                    fold(next);
                  }}
                >
                  {expanded ? <ChevronDown /> : <ChevronRight />}
                  <Folder />
                  <span className="grow">{name}</span>
                  {mod && (
                    <span
                      className={
                        mod.available ? "moduleTag" : "moduleTag warning"
                      }
                    >
                      {mod.available ? "Submodule" : "Unavailable"}
                    </span>
                  )}
                </button>
                {expanded && (
                  <div className="children">
                    {mod && (
                      <div className="pins">
                        {mod.base === mod.head ? mod.head?.slice(0, 8) : pins}
                      </div>
                    )}
                    {mod && !mod.available && (
                      <p className="missing">
                        Initialize this submodule and fetch its pinned commits
                        locally, then restart Trace.
                      </p>
                    )}
                    {renderTree(child, path + "/")}
                  </div>
                )}
              </div>
            );
          })}
        {dir.ids.map((i) => (
          <button
            key={i}
            title={files[i].path}
            onClick={() => focusFile(i)}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className={
              "file " +
              (sel === i ? "selected " : "") +
              (hover === i ? "linked " : "") +
              files[i].status
            }
          >
            {(overview ? files[i].stats : ids.has(i)) ? (
              <span className="refCode">{refCode(i)}</span>
            ) : (
              <FileCode2 />
            )}
            <span className="grow">{basename(files[i])}</span>
            {done.includes(i) ? (
              <CheckCircle2 color="#51d8b8" />
            ) : files[i].stats ? (
              stats(files[i])
            ) : ids.has(i) ? (
              <small>context</small>
            ) : null}
          </button>
        ))}
      </>
    );
  }
  const results: { i: number; line: number; label: string }[] = [];
  if (search !== null)
    for (const [i, x] of files.entries()) {
      if (hideTests && tests.has(i)) continue;
      const match = (s: string) =>
        s.toLowerCase().includes(search.toLowerCase());
      if (match(x.path)) results.push({ i, line: 0, label: x.path });
      for (const s of x.symbols)
        if (search && match(s.name))
          results.push({ i, line: s.line, label: s.name + " · " + x.path });
      if (results.length >= 50) break;
    }
  const internal = useMemo(() => {
    const byName = new Map(
      f.symbols
        .filter((s) => s.kind === "Function")
        .map((s) => [s.name.split("::").pop(), s]),
    );
    return f.calls.flatMap(([name, idx, at]) => {
      const target = byName.get(name);
      return target
        ? [
            {
              target,
              at,
              caller: idx === null ? "Module" : f.symbols[idx].name,
            },
          ]
        : [];
    });
  }, [f]);
  const src = source || !f.stats;
  return (
    <>
      <nav>
        <div className="brand">
          <GitBranch />
          Trace
        </div>
        <Picker review={review} />
        <span className="range">
          <GitPullRequest />
          {range}
        </span>
        <div className="grow" />
        <Checkpoint
          review={review}
          done={done}
          carry={saveMarks}
          open={(i) => {
            if (tests.has(i)) setHideTests(false);
            focusFile(i);
          }}
        />
        <Groups
          {...{ proposal, checked, toggleCheck }}
          load={(q) => {
            loadProposal(q);
            setChecked(new Set());
            updateQuestions({ query: "", page: 0 });
            cameras.current.delete(Number(hideTests) + ":questions");
          }}
          graph={() => {
            remember();
            updateQuestions({ query: "", page: 0 });
            showQuestions(true);
            expand(false);
            trace(false);
            setHover(null);
          }}
          review={review}
          links={allLinks}
          done={done}
          open={(i, line) => {
            if (tests.has(i)) setHideTests(false);
            focusFile(i, line);
          }}
        />
        <Architecture
          before={priorLinks}
          files={files}
          links={allLinks}
          select={sel}
          open={focusFile}
          hidden={hideTests ? tests : noFiles}
        />
        <button className="search" onClick={() => query("")}>
          <Search />
          Find file or symbol <kbd>⌘ K</kbd>
        </button>
        <button title="Keyboard shortcuts" onClick={() => show(true)}>
          <Keyboard />
        </button>
      </nav>
      <div className="heading">
        <button title="Toggle sidebar" onClick={() => toggle(!side)}>
          <PanelLeft />
        </button>
        <div className="graphChoice">
          {["Files", "Behavior"].map((name, k) => (
            <button
              key={name}
              aria-pressed={!questions && !tracing && behavior === !!k}
              onClick={() => {
                if (!questions && !tracing && behavior === !!k) return;
                remember();
                setBehavior(!!k);
                showQuestions(false);
                trace(false);
                expand(false);
                setHover(null);
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {!questions && !tracing && !wide && <Lens value={lens} set={setLens} />}
        <b>{review.title}</b>
        <small>
          <em>
            +
            {changes.reduce((n, i) => n + (Number(files[i].stats![0]) || 0), 0)}
          </em>{" "}
          <i>
            −
            {changes.reduce((n, i) => n + (Number(files[i].stats![1]) || 0), 0)}
          </i>
        </small>
        <div className="grow" />
        <button
          className="hideTests"
          role="switch"
          aria-label="Hide tests"
          aria-checked={hideTests}
          onClick={toggleTests}
          title="Filter test files by path and filename"
        >
          <span />
          Hide tests ({allChanges.length - filtered.changes.length})
        </button>
        <progress max={changes.length || 1} value={visibleDone.length} />
        {visibleDone.length} / {changes.length} reviewed
      </div>
      {emptyReview ? (
        <main className="testsOnly">
          <p>All {allChanges.length} changed files are tests.</p>
          <button className="mode" onClick={toggleTests}>
            Show tests
          </button>
        </main>
      ) : (
        <main>
          {side && (
            <aside>
              <header>
                <select
                  aria-label="Files to show"
                  value={ranked ? "priority" : allFiles ? "all" : "changed"}
                  onChange={(e) => {
                    rank(e.target.value === "priority");
                    setAll(e.target.value === "all");
                  }}
                >
                  <option value="changed">
                    {scoped ? "Cluster files" : "Review files"}
                  </option>
                  <option value="priority">Review first</option>
                  <option value="all">All files</option>
                </select>
                <span className="badge">
                  {ranked
                    ? scope.length
                    : allFiles
                      ? files.length - (hideTests ? tests.size : 0)
                      : scope.length +
                        [...ids].filter((i) => !files[i].stats).length}
                </span>
              </header>
              {saved.length > 0 && (
                <details className="saved">
                  <summary>★ Bookmarks ({saved.length})</summary>
                  {saved.map((i) => (
                    <button key={i} onClick={() => focusFile(i)}>
                      {files[i].path}
                    </button>
                  ))}
                </details>
              )}
              {ranked ? (
                <div className="ranking">
                  <p>Heuristic order · {scope.length} files</p>
                  {order.map(({ i, reasons, rank }) => (
                    <button
                      key={i}
                      title={files[i].path}
                      onClick={() => focusFile(i)}
                      onMouseEnter={() => setHover(i)}
                      onMouseLeave={() => setHover(null)}
                      className={
                        (sel === i ? "selected " : "") +
                        (hover === i ? "linked " : "") +
                        "priority p" +
                        rank
                      }
                    >
                      <span className="refCode">{refCode(i)}</span>
                      <div className="grow">
                        <b>{basename(files[i])}</b>
                        <div>{reasons.join(" · ")}</div>
                      </div>
                      {done.includes(i) && <CheckCircle2 />}
                    </button>
                  ))}
                </div>
              ) : (
                renderTree(root)
              )}
            </aside>
          )}
          {!wide && side && <Divider side="left" />}
          {!wide && (
            <LogicGuide files={files} changes={changes} filter={lens}>
              <CameraContext.Provider value={camera}>
                <ReactFlowProvider
                  key={
                    epoch +
                    ":" +
                    route +
                    (tracing
                      ? "flow"
                      : behavior
                        ? "behavior"
                        : overview
                          ? "all"
                          : current
                            ? "cluster"
                            : "local")
                  }
                >
                  {tracing ? (
                    <FunctionFlow
                      id={sel}
                      file={f}
                      line={line}
                      go={(l) => {
                        repeatJump((n) => n + 1);
                        jump(l);
                        mode(l > 0);
                      }}
                      leave={() => trace(false)}
                    />
                  ) : questions ? (
                    <QuestionMap
                      {...{
                        proposal,
                        checked,
                        toggleCheck,
                      }}
                      hidden={hideTests ? tests : noFiles}
                      {...questionView}
                      update={(query, page) => updateQuestions({ query, page })}
                      {...{ files, select: sel, line, hover, setHover }}
                      leave={() => {
                        remember();
                        showQuestions(false);
                      }}
                      go={(i, offset, sourceLine = 0) => {
                        remember();
                        pick(i);
                        jump(sourceLine || -offset);
                        mode(sourceLine > 0);
                        repeatJump((n) => n + 1);
                      }}
                    />
                  ) : behavior ? (
                    <BehaviorGraph
                      {...{ symbolScope, setSymbolScope }}
                      files={files}
                      links={allLinks}
                      before={priorLinks}
                      hidden={hideTests ? tests : noFiles}
                      select={sel}
                      line={line}
                      hover={hover}
                      setHover={setHover}
                      leave={() => {
                        remember();
                        setBehavior(false);
                      }}
                      open={(i, l) => {
                        open(i, l);
                        repeatJump((n) => n + 1);
                      }}
                    />
                  ) : overview ? (
                    <Overview
                      files={files}
                      links={links}
                      changes={changes}
                      explore={(members, number, initial) => {
                        open(initial);
                        setCluster({ members, number });
                        mapCluster(true);
                        setOverview(false);
                        setAll(false);
                        rank(false);
                        fold(new Map());
                      }}
                      done={done}
                      choose={focusFile}
                      local={focusFile}
                      select={sel}
                      hover={hover}
                      setHover={setHover}
                    />
                  ) : current ? (
                    <ClusterMap
                      cluster={current}
                      files={files}
                      links={graphLinks}
                      select={sel}
                      hover={hover}
                      setHover={setHover}
                      choose={open}
                      card={(i, z, show) => (
                        <FileCard i={i} f={files[i]} zoom={z} open={show} />
                      )}
                      focus={focusFile}
                      overview={() => {
                        remember();
                        setOverview(true);
                      }}
                    />
                  ) : (
                    <Graph
                      returnCluster={
                        cluster
                          ? () => {
                              remember();
                              mapCluster(true);

                              setAll(false);
                            }
                          : undefined
                      }
                      overview={() => {
                        remember();
                        setOverview(true);
                      }}
                      canOverview={!!changes.length}
                      {...{
                        files,
                        links: focusLinks,
                        ids,
                        select: sel,
                        open,
                        depth,
                        setDepth: (n: number) => {
                          center(sel);
                          changeDepth(n);
                        },
                        context,
                        toggleContext: () => {
                          center(sel);
                          showContext(!context);
                        },
                        hover,
                        setHover,
                        focusOn: () => {
                          center(sel);
                          showContext(true);
                        },
                      }}
                    />
                  )}
                </ReactFlowProvider>
              </CameraContext.Provider>
            </LogicGuide>
          )}
          {!wide && <Divider side="right" />}
          <article className={wide ? "wide" : ""}>
            <header className="fileHeader">
              <button
                title="Previous file"
                disabled={!history.length}
                onClick={() => back()}
              >
                <ArrowLeft />
              </button>
              <button
                title="Forward"
                disabled={!future.length}
                onClick={() => back(true)}
              >
                <ArrowRight />
              </button>
              {f.stats && (
                <button
                  title="Bookmark"
                  aria-pressed={stars.includes(f.path)}
                  onClick={bookmark}
                >
                  {stars.includes(f.path) ? "★" : "☆"}
                </button>
              )}
              <b className="grow" title={f.path}>
                {f.path}
              </b>
              <button title="Expand or restore" onClick={() => expand(!wide)}>
                {wide ? <Shrink /> : <Expand />}
              </button>
            </header>
            <div className="tabs">
              <button
                className={!src ? "chosen" : ""}
                disabled={!f.stats}
                onClick={() => {
                  mode(false);
                  jump(0);
                }}
              >
                Diff
              </button>
              <button
                className={src ? "chosen" : ""}
                onClick={() => mode(true)}
              >
                Source
              </button>
              {[...f.symbols, ...f.before].some(
                (s) => s.kind === "Function",
              ) && (
                <button
                  className={tracing ? "chosen" : ""}
                  onClick={() => {
                    if (!tracing) remember();
                    trace(!tracing);
                    expand(false);
                  }}
                >
                  Flow
                </button>
              )}
              <div className="grow" />
              {f.stats && (
                <button
                  className={"review " + (done.includes(sel) ? "done" : "")}
                  onClick={reviewed}
                >
                  <Check />
                  {done.includes(sel) ? "Reviewed" : "Mark reviewed"}
                </button>
              )}
              {f.stats && visibleDone.length < changes.length && (
                <button
                  title="Mark reviewed and advance to next unreviewed file (N)"
                  onClick={nextReview}
                >
                  Next →
                </button>
              )}
            </div>
            {!src && (
              <Interfaces key={"api" + sel} file={f} go={(l) => open(sel, l)} />
            )}
            {!!affected.length && (
              <details className="risks">
                <summary>
                  Possible unchanged consumers ({affected.length})
                </summary>
                {affected.map(([i, label]) => (
                  <button key={i} onClick={() => focusFile(i)}>
                    {files[i].path} · {label}
                  </button>
                ))}
              </details>
            )}
            {!!risks.length && (
              <details className="risks" open>
                <summary>Possible incompatible uses ({risks.length})</summary>
                {risks.map((r, j) => (
                  <button
                    key={j}
                    onClick={() => open(r.file, r.line, true)}
                    title={files[r.file].path}
                  >
                    <code>{r.field}</code> · {r.reason} ·{" "}
                    {basename(files[r.file])} L{r.line} · {files[r.file].status}
                  </button>
                ))}
              </details>
            )}
            <Code
              flowJump={flowJump}
              inline={tracing && f.status !== "Deleted"}
              openDiff={(offset) => {
                jump(-offset);
                mode(false);
              }}
              key={sel}
              file={f}
              id={sel}
              source={src}
              line={line}
            />
            <footer>
              <header>
                <Network />
                Connections{" "}
                <span className="badge">
                  {links[sel].length + internal.length}
                </span>
              </header>
              {links[sel].map(({ from, to, label }, k) => {
                const i = from === sel ? to : from;
                return (
                  <button
                    key={k}
                    title={files[i].path}
                    onClick={() => focusFile(i)}
                  >
                    {from === sel ? <ArrowDownRight /> : <ArrowUpLeft />}
                    {icons(files[i])}
                    <b className="grow">{basename(files[i])}</b>
                    <code>{label}</code>
                    <ChevronRight />
                  </button>
                );
              })}
              {internal.map(({ target, caller, at }, k) => (
                <div className="internal" key={k}>
                  <button title="Go to call site" onClick={() => open(sel, at)}>
                    {caller} <code>L{at}</code>
                  </button>
                  →
                  <button
                    title="Go to definition"
                    onClick={() => open(sel, target.line)}
                  >
                    {target.name}()
                  </button>
                </div>
              ))}
              {!internal.length && !links[sel].length && (
                <p>No inferred connections</p>
              )}
            </footer>
          </article>
        </main>
      )}
      {(help || search !== null) && (
        <div
          className="overlay"
          onClick={() => {
            show(false);
            query(null);
          }}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {help ? (
              <>
                <header>
                  Keyboard shortcuts
                  <div className="grow" />
                  <button onClick={() => show(false)}>
                    <X />
                  </button>
                </header>
                {[
                  "Ctrl / ⌘ K    Search all files and symbols",
                  "J / K    Next / previous change",
                  "R    Toggle reviewed",
                  "N    Review and advance",
                  "Alt + ← / →    Back or forward",
                  "F    Recenter on selection",
                  "Esc    Close overlay or expanded code",
                  "O    Toggle whole PR overview",
                  "Double-click a node for symbols, then again for edits.",
                  "Select a symbol to jump to source.",
                  "Edges are inferred from names and literal ROS topics.",
                ].map((s) => (
                  <p key={s}>{s}</p>
                ))}
              </>
            ) : (
              <>
                <input
                  autoFocus
                  placeholder="Search files and symbols…"
                  value={search!}
                  onChange={(e) => query(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && results.length)
                      focusFile(results[0].i, results[0].line);
                  }}
                />
                {results.map(({ i, line, label }, k) => (
                  <button key={k} onClick={() => focusFile(i, line)}>
                    {icons(files[i])}
                    {label}
                  </button>
                ))}
                {!results.length && <p>No matches</p>}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
fetch("/review")
  .then((r) => r.json())
  .then((review) => {
    setSession(review?.session);
    createRoot(document.querySelector("#root")!).render(
      !review ? (
        <Picker />
      ) : review.files.length ? (
        <App review={review} />
      ) : (
        <>
          <Picker review={review} />
          <p>No files available.</p>
          {Object.entries((review as Review).modules).map(([path, m]) => (
            <p key={path}>
              {path} ·{" "}
              {m.available
                ? "Empty submodule"
                : "Submodule unavailable. Fetch the pinned commits and restart Trace."}
            </p>
          ))}
        </>
      ),
    );
  });
