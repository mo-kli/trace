import { useEffect, useMemo, useState } from "react";
import WorkerFactory from "./features.worker?worker&inline";
import { api } from "./session";
import type { DetailProps } from "./Detail";
import { sliceScope } from "./components";
import { type Feature, type Unit, displayName } from "./features";
export function Slices({
  files,
  focus,
  open,
  before,
  links,
  hidden,
}: DetailProps) {
  const ids = useMemo(
    () => sliceScope(files, before, links, hidden, focus),
    [files, before, links, hidden, focus],
  );
  const [page, go] = useState(0),
    [take, more] = useState(20);
  const [rows, set] = useState<Feature[] | null>();
  const [query, filter] = useState("");
  const scope = useMemo(
    () => [ids[0], ...ids.slice(page * 12 + 1, page * 12 + 13)],
    [ids, page],
  );
  useEffect(() => {
    if (!ids.length || ids[0] !== focus) return;
    set(undefined);
    let worker: Worker;
    try {
      worker = new WorkerFactory();
      worker.onmessage = ({ data }) => {
        if (data.rows) set(data.rows);
        else if (data.failed) set(null);
      };
      worker.onerror = () => set(null);
      worker.postMessage({
        base: location.origin + api,
        files: scope.map((i) => {
          const { path, status, symbols, before } = files[i];
          return [i, { path, status, symbols, before }];
        }),
      });
    } catch {
      set(null);
      return;
    }
    return () => worker.terminate();
  }, [scope, files, focus, ids]);
  const grouped = useMemo(() => {
    const uses = new Map<Unit, number>();
    const relevant = (rows ?? []).filter(
      (r) => r.anchor.file === focus || r.support.some((s) => s.file === focus),
    );
    for (const r of rows ?? [])
      for (const u of r.support) uses.set(u, (uses.get(u) ?? 0) + 1);
    relevant.sort(
      (a, b) =>
        b.edited.size - a.edited.size || b.support.length - a.support.length,
    );
    return { relevant, uses };
  }, [rows, focus]);
  if (!files[focus].stats)
    return <p>Select a changed file to trace a slice.</p>;
  const match = (u: Unit) =>
    (displayName(u) + " " + files[u.file].path + " " + u.sample)
      .toLowerCase()
      .includes(query.toLowerCase());
  const results = grouped.relevant.filter(
    (r) => !query || match(r.anchor) || r.support.some(match),
  );
  function unit(u: Unit, label: string) {
    const count = grouped.uses.get(u) ?? 0;
    return (
      <button
        className="sliceUnit"
        onClick={() => open(u.file, u.add ? u.line : undefined)}
      >
        <small>
          {label} · {files[u.file].path}
        </small>
        <strong>{displayName(u)}</strong>
        <em>+{u.add}</em>
        <i>−{u.del}</i>
        {count > 1 && <b>Shared by {count}</b>}
        <code>{u.sample.slice(0, 200)}</code>
      </button>
    );
  }
  return (
    <>
      <div className="bar">
        <input
          placeholder="Find symbol, path or edit"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {ids.length > 13 && (
          <button disabled={!page} onClick={() => go(page - 1)}>
            Previous
          </button>
        )}
        <small>
          Selected file + {scope.length - 1} of {ids.length - 1} changed
          neighbors
        </small>
        {ids.length > 13 && (
          <button
            disabled={page * 12 + 13 >= ids.length}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        )}
      </div>
      <p>
        {rows
          ? results.length +
            " proposed slices touching this file. References and shared edits are inferred within this batch."
          : rows === null
            ? "Analysis failed. Open the diff to inspect this file."
            : "Analyzing selected patches…"}
      </p>
      {results.slice(0, take).map(({ anchor, support, edited }, k) => (
        <article className="sliceCard" key={k}>
          {unit(anchor, anchor.kind)}
          {support.length > 0 && (
            <div>
              {support.slice(0, 12).map((u, i) => (
                <div key={i}>
                  {unit(
                    u,
                    edited.has(u) ? "Referenced in edit" : "Referenced in body",
                  )}
                </div>
              ))}
              {support.length > 12 && (
                <small>Showing 12 of {support.length} references</small>
              )}
            </div>
          )}
        </article>
      ))}
      {results.length > take && (
        <button onClick={() => more(take + 20)}>Show more slices</button>
      )}
    </>
  );
}
