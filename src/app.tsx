import { useEffect, useMemo, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ReactFlow,
  Background,
  MarkerType,
  ReactFlowProvider,
  useReactFlow,
  Position,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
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
  Braces,
  PanelLeft,
  Radio,
  Keyboard,
  X,
  ArrowLeft,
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
const icons = (f: FileInfo) =>
  msg(f) ? <Box /> : f.topics.length ? <Radio /> : <Braces />;
const stats = (f: FileInfo) =>
  f.stats && (
    <small>
      <em>+{f.stats[0]}</em> <i>−{f.stats[1]}</i>
    </small>
  );
function Graph({
  files,
  links,
  focus,
  select,
  open,
}: {
  files: FileInfo[];
  links: ReturnType<typeof index>;
  focus: number;
  select: number;
  open: (i: number, line?: number) => void;
}) {
  const flow = useReactFlow();
  const [depth, setDepth] = useState(2),
    [zoom, setZoom] = useState(1);
  const [extra, setExtra] = useState<number[]>([]);
  useEffect(() => setExtra([]), [focus]);
  const lastClick = useRef({ id: "", time: 0 });
  const detail = zoom > 1.17;
  const { nodes, edges } = useMemo(() => {
    const ids = new Set([focus, ...extra]);
    for (let l = 0; l < depth + (extra.length ? 1 : 0); l++)
      for (const id of [...ids])
        for (const e of links[id])
          if (ids.size < 36) ids.add(e.from === id ? e.to : e.from);
    const g = new dagre.graphlib.Graph()
      .setGraph({ nodesep: 40, ranksep: 74 })
      .setDefaultEdgeLabel(() => ({}));
    for (const i of ids)
      g.setNode(String(i), { width: 205, height: detail ? 155 : 78 });
    const edges = [...ids]
      .flatMap((i) => links[i].filter((e) => e.from === i && ids.has(e.to)))
      .map(({ from, to, label }, k) => {
        g.setEdge(String(from), String(to));
        return {
          id: String(k),
          source: String(from),
          target: String(to),
          label,
          style: { stroke: "#71859e", strokeWidth: 1.6 },
          markerEnd: { type: MarkerType.ArrowClosed, color: "#93a9c1" },
          labelStyle: {
            fill: "#a6bad2",
            fontFamily: "monospace",
            fontSize: 12,
          },
          labelBgStyle: { fill: "#101722" },
          labelBgPadding: [6, 4] as [number, number],
        };
      });
    dagre.layout(g);
    const nodes = [...ids].map((i) => {
      const f = files[i],
        pos = g.node(String(i));
      return {
        id: String(i),
        position: { x: pos.x - 102, y: pos.y - 39 },
        sourcePosition: Position.Bottom,
        targetPosition: Position.Top,
        data: {
          label: (
            <div className={"card " + f.status}>
              <div className="row">
                <span
                  className={
                    "icon " +
                    (msg(f) ? "purple" : f.topics.length ? "blue" : "")
                  }
                >
                  {icons(f)}
                </span>
                <div className="grow">
                  <b>{title(f)}</b>
                  <div>{kind(f)}</div>
                </div>
                <u title={f.status} />
              </div>
              {detail && (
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
              )}
            </div>
          ),
        },
      };
    });
    return { nodes, edges };
  }, [focus, depth, detail, extra, files, links]);
  const fit = () =>
    flow.fitView({ padding: 0.15, maxZoom: 1.1, duration: 200 });
  useEffect(() => {
    const t = setTimeout(fit, 60);
    return () => clearTimeout(t);
  }, [focus, depth]);
  return (
    <section>
      <header>
        <Network />
        Dependency graph
        <div className="grow" />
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
        onDoubleClickCapture={() => {
          const { id, time } = lastClick.current;
          if (!id || performance.now() - time > 650) return;
          setZoom(1.35);
          requestAnimationFrame(() => {
            const target = flow.getNode(id);
            if (target)
              flow.setCenter(target.position.x + 102, target.position.y + 76, {
                zoom: 1.35,
              });
          });
        }}
      >
        <style>
          {'.react-flow__node[data-id="' +
            select +
            '"] .card{border-color:var(--mint);box-shadow:0 0 0 3px #4cd8b326,0 6px 18px #0006;background:#142e31}'}
        </style>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          minZoom={0.12}
          maxZoom={2.2}
          nodesConnectable={false}
          nodesDraggable={false}
          zoomOnDoubleClick={false}
          onMove={(_, v) => setZoom(v.zoom)}
          onNodeClick={(_, n) => {
            lastClick.current = { id: n.id, time: performance.now() };
            open(+n.id);
          }}
          fitView
          fitViewOptions={{ maxZoom: 1.1 }}
        >
          <Background gap={20} size={1} color="#354051" />
        </ReactFlow>
        <div className="legend">
          {["Modified", "Added", "Deleted", "Unchanged"].map((s) => (
            <span className={s} key={s}>
              <u />
              {s}
            </span>
          ))}
        </div>
        <div className="tools">
          <button title="Zoom out" onClick={() => flow.zoomOut()}>
            <Minus />
          </button>
          {Math.round(zoom * 100)}%
          <button title="Zoom in to symbols" onClick={() => flow.zoomIn()}>
            <Plus />
          </button>
          <button title="Fit graph" onClick={fit}>
            <Maximize />
          </button>
        </div>
        <button
          className="focus"
          onClick={() => {
            setExtra([select]);
            setTimeout(fit, 80);
          }}
        >
          Expand selected
        </button>
      </div>
    </section>
  );
}
function Code({
  file,
  id,
  line,
  source,
}: {
  file: FileInfo;
  id: number;
  line: number;
  source: boolean;
}) {
  const [data, set] = useState<{ source: string; patch: string }>(),
    [scroll, move] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch("/file/" + id)
      .then((r) => r.json())
      .then(set);
  }, [id]);
  const rows = useMemo(() => {
    let n = 1,
      old = 1;
    if (!data) return [];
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
  }, [source, data]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = Math.max(0, (line - 4) * 23);
  }, [line, source, data]);
  const start = Math.max(0, Math.floor(scroll / 23) - 5);
  return (
    <div
      ref={box}
      className="code"
      onScroll={(e) => move(e.currentTarget.scrollTop)}
    >
      {!data ? (
        "Loading…"
      ) : (
        <div style={{ height: rows.length * 23, paddingTop: start * 23 }}>
          {rows.slice(start, start + 100).map((r, k) => (
            <div
              key={start + k}
              className={
                "loc " +
                (r.mark === "+"
                  ? "add"
                  : r.mark === "-"
                    ? "del"
                    : r.mark === "@"
                      ? "hunk"
                      : source && line === r.n
                        ? "highlight"
                        : "")
              }
            >
              {!source && <span>{r.old || ""}</span>}
              <span>{r.n || ""}</span>
              <strong>{r.mark === "@" ? "" : r.mark}</strong>
              <code
                dangerouslySetInnerHTML={{
                  __html: hl.highlight(r.text, {
                    language: file.path.endsWith(".py") ? "python" : "cpp",
                  }).value,
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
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
function App({ review }: { review: Review }) {
  const { files, repo, range, base, head } = review;
  const links = useMemo(() => index(files), [files]);
  const changes = useMemo(
    () => files.map((f, i) => (f.stats ? i : -1)).filter((i) => i >= 0),
    [files],
  );
  const initial = changes.find((i) => msg(files[i])) ?? changes[0] ?? 0;
  const [sel, pick] = useState(initial),
    [focus, center] = useState(initial),
    [line, jump] = useState(0),
    [source, mode] = useState(false),
    [wide, expand] = useState(false),
    [side, toggle] = useState(window.innerWidth > 1000),
    [search, query] = useState<string | null>(null),
    [help, show] = useState(false),
    [history, push] = useState<number[]>([]);
  const key = "paths:" + base + head;
  const [done, mark] = useState<number[]>(() => {
    const paths = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    return changes.filter((i) => paths.has(files[i].path));
  });
  const f = files[sel];
  function open(i: number, l = 0, recenter = false) {
    if (window.innerWidth <= 1000) toggle(false);
    if (sel !== i) push((h) => [...h, sel]);
    pick(i);
    jump(l);
    mode(!files[i].stats || !!l);
    query(null);
    if (recenter) center(i);
  }
  function reviewed() {
    if (!f.stats) return;
    const d = done.includes(sel)
      ? done.filter((i) => i !== sel)
      : [...done, sel];
    mark(d);
    localStorage.setItem(key, JSON.stringify(d.map((i) => files[i].path)));
  }
  function back() {
    if (history.length) {
      open(history.at(-1)!, 0, true);
      push(history.slice(0, -1));
    }
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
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
      if (e.key === "r") reviewed();
      if (e.key === "?") show(true);
      if (e.key === "f") center(sel);
      if (e.key === "j" || e.key === "k") {
        const n = changes.length;
        if (n)
          open(
            changes[(changes.indexOf(sel) + (e.key === "j" ? 1 : -1) + n) % n],
            0,
            true,
          );
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  const [allFiles, setAll] = useState(false);
  const [collapsed, fold] = useState(new Map<string, boolean>());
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
      if (allFiles || m.base !== m.head || !m.available)
        directory(path.split("/"));
    }
    files.forEach((file, i) => {
      if (allFiles || file.stats)
        directory(file.path.split("/").slice(0, -1)).ids.push(i);
    });
    return tree;
  }, [files, allFiles, review.modules]);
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
            onClick={() => open(i, 0, true)}
            className={"file " + (sel === i ? "selected" : "")}
          >
            {done.includes(i) ? (
              <CheckCircle2 color="#51d8b8" />
            ) : (
              <FileCode2 />
            )}
            <span className="grow">{basename(files[i])}</span>
            {stats(files[i])}
          </button>
        ))}
      </>
    );
  }
  const results: { i: number; line: number; label: string }[] = [];
  if (search !== null)
    for (const [i, x] of files.entries()) {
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
        <div className="repo">
          <Folder />
          {repo}
        </div>
        <span className="range">
          <GitPullRequest />
          {range}
        </span>
        <div className="grow" />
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
        <progress max={changes.length || 1} value={done.length} />
        {done.length} / {changes.length} reviewed
      </div>
      <main>
        {side && (
          <aside>
            <header>
              <select
                aria-label="Files to show"
                value={allFiles ? "all" : "changed"}
                onChange={(e) => setAll(e.target.value === "all")}
              >
                <option value="changed">Changed files</option>
                <option value="all">All files</option>
              </select>
              <span className="badge">
                {allFiles ? files.length : changes.length}
              </span>
            </header>
            {renderTree(root)}
          </aside>
        )}
        {!wide && (
          <ReactFlowProvider>
            <Graph {...{ files, links, focus, select: sel, open }} />
          </ReactFlowProvider>
        )}
        <article className={wide ? "wide" : ""}>
          <header>
            <button
              title="Previous file"
              disabled={!history.length}
              onClick={back}
            >
              <ArrowLeft />
            </button>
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
            <button className={src ? "chosen" : ""} onClick={() => mode(true)}>
              Source
            </button>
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
          </div>
          {!src && (
            <Interfaces key={"api" + sel} file={f} go={(l) => open(sel, l)} />
          )}
          <Code key={sel} file={f} id={sel} source={src} line={line} />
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
                <button key={k} onClick={() => open(i, 0, true)}>
                  {from === sel ? <ArrowDownRight /> : <ArrowUpLeft />}
                  {icons(files[i])}
                  <b className="grow">{title(files[i])}</b>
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
                  "F    Recenter on selection",
                  "Esc    Close overlay or expanded code",
                  "Double-click a node or zoom in to reveal symbols.",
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
                      open(results[0].i, results[0].line, true);
                  }}
                />
                {results.map(({ i, line, label }, k) => (
                  <button key={k} onClick={() => open(i, line, true)}>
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
  .then((review) =>
    createRoot(document.querySelector("#root")!).render(
      review.files.length ? (
        <App review={review} />
      ) : (
        <>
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
    ),
  );
