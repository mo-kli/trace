/// <reference types="vite/client" />
import { api } from "./session";
import { useEffect, useMemo, useState } from "react";
import { ClusterMap } from "./ClusterMap";
import { featureMap } from "./featureMap";
import WorkerFactory from "./features.worker?worker&inline";
import { displayName, type Feature, type Unit } from "./features";
import type { FileInfo } from "./model";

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
        base: location.origin + api,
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
  const [term, apply] = useState(query);
  useEffect(() => {
    const t = setTimeout(() => apply(query), 180);
    return () => clearTimeout(t);
  }, [query]);
  const filtered = useMemo(() => {
    const q = term.toLowerCase().trim();
    return (rows ?? []).filter(
      (r) =>
        !q ||
        [r.anchor, ...r.support].some((u) =>
          (displayName(u) + " " + (files[u.file]?.path ?? u.sample))
            .toLowerCase()
            .includes(q),
        ),
    );
  }, [rows, files, term]);
  const map = useMemo(() => featureMap(filtered, files), [filtered, files]);
  const [hot, highlight] = useState<number | null>(null);
  function pick(i: number) {
    const u = map.units[i];
    if (u.question !== undefined) focus(u.question);
    else go(u.file, u.offset, overlay ? u.line : 0);
  }
  const selected = map.units.findIndex(
    (u) =>
      u.file === select && (overlay ? u.line === line : u.offset === -line),
  );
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
  const tools = (
    <>
      {" "}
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
    </>
  );
  if (!rows || !filtered.length)
    return (
      <section>
        <header className="graphBar">{tools}</header>
        <p>
          {rows
            ? "No matching changes. Check search and hidden tests."
            : progress < 0
              ? "Could not load changes. Reopen Features to retry."
              : "Reading changes · " + progress + " / " + changes.length}
        </p>
      </section>
    );
  return (
    <section className="featureGraph">
      <header className="graphBar">{tools}</header>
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
      <ClusterMap
        files={map.nodes}
        cluster={map.cluster}
        links={map.links}
        feature={{
          tools: <small>{map.units.length} units · Gold = shared</small>,
          title: (i) => displayName(map.units[i]),
          shared: (i) => (count.get(map.units[i]) ?? 0) > 1,
        }}
        select={selected}
        hover={
          hot !== null && map.units[hot]
            ? hot
            : hover === null
              ? null
              : map.units.findIndex((u) => u.file === hover)
        }
        setHover={(i) => {
          highlight(i);
          setHover(i === null ? null : (map.units[i]?.file ?? null));
        }}
        choose={pick}
        focus={pick}
        overview={leave}
        card={(i) => card(map.units[i], 0, 0)}
      />
    </section>
  );
}
