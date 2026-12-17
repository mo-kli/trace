import { useEffect, useMemo, useState } from "react";
import type { DetailProps } from "./Detail";
import { api } from "./session";
import { membersOf } from "./components";
import { align, type Step, type Chart } from "./steps";
import { functionEdits } from "./graph";
export function Behavior({ files, focus, open }: DetailProps) {
  const f = files[focus];
  const [patch, set] = useState(""),
    [pick, choose] = useState<number>(),
    [only, toggle] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch(api + "/file/" + focus, { signal: abort.signal })
      .then((r) => r.json())
      .then((data) => set(data.patch))
      .catch(() => {});
    return () => abort.abort();
  }, [focus]);
  const entries = useMemo(() => {
    const edits = new Map(
      functionEdits(f, patch).map((e) => [e.symbol, e.volume]),
    );
    const functions = (syms: typeof f.symbols) =>
      new Map(syms.filter((s) => s.kind === "Function").map((s, i) => [s, i]));
    const old = functions(
        f.status === "Deleted" || !f.stats ? f.symbols : f.before,
      ),
      next = functions(f.symbols);
    return membersOf(f)
      .filter((m) => (m.current ?? m.prior)!.kind === "Function")
      .map((m, key) => ({
        ...m,
        key,
        base: m.prior && old.get(m.prior),
        head: m.current && next.get(m.current),
        volume: edits.get((m.current ?? m.prior)!) ?? 0,
      }))
      .sort((a, b) => b.volume - a.volume);
  }, [f, patch]);
  const selected = entries.find((e) => e.key === pick) ?? entries[0];
  if (!selected)
    return <p>No Python or C++ function definitions indexed here.</p>;
  return (
    <>
      <div className="bar">
        <select
          aria-label="Function"
          style={{ maxWidth: "70%" }}
          value={selected.key}
          onChange={(e) => choose(+e.target.value)}
        >
          {entries.map((m) => (
            <option key={m.key} value={m.key}>
              {m.volume ? m.volume + " edits · " : ""}
              {m.scope && m.scope + "."}
              {(m.current ?? m.prior)!.signature}
            </option>
          ))}
        </select>
        <button aria-pressed={only} onClick={() => toggle(!only)}>
          Changed steps only
        </button>
      </div>
      <Comparison
        key={selected.key}
        file={focus}
        base={selected.base}
        head={selected.head}
        only={only}
        open={open}
      />
    </>
  );
}
function Comparison({
  file,
  base,
  head,
  only,
  open,
}: {
  file: number;
  base?: number;
  head?: number;
  only: boolean;
  open: DetailProps["open"];
}) {
  const [result, set] = useState<[Chart | null, Chart | null] | string>();
  useEffect(() => {
    const abort = new AbortController();
    async function get(side: string, k?: number) {
      if (k === undefined) return null;
      const data = await fetch(api + "/steps/" + side + "/" + file + "/" + k, {
        signal: abort.signal,
      }).then((r) => r.json());
      if (!data?.steps)
        throw Error(data?.error || "Flow unavailable for " + side);
      return data as Chart;
    }
    Promise.all([get("base", base), get("head", head)])
      .then(set)
      .catch((e) => {
        if (!abort.signal.aborted) set(e.message);
      });
    return () => abort.abort();
  }, [file, base, head]);
  if (!result || typeof result === "string")
    return <p>{result ?? "Comparing control flow…"}</p>;
  const rows = align(...result),
    count = rows.filter((r) => r.changed).length;
  function cell(step: Step | undefined, side: number) {
    if (!step) return <div />;
    const chart = result![side] as Chart;
    return (
      <button onClick={() => open(file, side ? step.line : undefined)}>
        <small>
          L{step.line} · {step.kind}
        </small>
        <code>{step.text}</code>
        <small>
          {step.targets
            .map(
              ([, id, label]) =>
                label + " → " + (id ? "L" + chart.steps[id].line : "exit"),
            )
            .join("　")}
        </small>
      </button>
    );
  }
  return (
    <>
      <p>
        {count} changed steps · Static Python/C++ control flow in source order.
        Compound statements may hide nested paths. Select a base step for the
        file diff or a head step for source.
      </p>
      <div className="flowPair">
        <b>Before</b>
        <b>After</b>
      </div>
      {rows.map(({ left, right, changed }, i) =>
        only && !changed ? null : (
          <div className={"flowPair " + (changed ? "edited" : "")} key={i}>
            {cell(left, 0)}
            {cell(right, 1)}
          </div>
        ),
      )}
    </>
  );
}
