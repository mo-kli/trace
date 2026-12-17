import { Flag, useGuide, best, Comparison, label } from "./LogicGuide";
import { useEffect, useMemo, useState } from "react";
import { ClusterMap } from "./ClusterMap";
import { behavioralGraph, type Component } from "./behaviorGraph";
import type { Input, Recovery } from "./recovery";
import Factory from "./recovery.worker?worker&inline";
import { basename } from "./model";
import "./behavior.css";

type Scope = { all: boolean; helpers: boolean };
const cache = new WeakMap<
  Input["files"],
  { hidden: Input["hidden"]; result: Recovery }
>();
type Props = Input & {
  symbolScope: Scope;
  setSymbolScope: (s: Scope) => void;
  select: number;
  line: number;
  hover: number | null;
  setHover: (i: number | null) => void;
  open: (i: number, line?: number) => void;
  leave: () => void;
};
const colors: Record<string, string> = {
  "Library call": "#b99bff",
  Decision: "#ffc773",
  Orchestrator: "#6bc4ff",
  "Shared helper": "#98a9bf",
  "Entry point": "#81c9ef",
  "Root caller": "#81c9ef",
};
const ink = (status: string) =>
  status === "Added"
    ? "#58e2b9"
    : status === "Removed"
      ? "#ff8b99"
      : status === "Stable"
        ? "#92a7c1"
        : "#ffcb78";
function preferred(n: Component) {
  return n.members.find((m) => m.delta !== "Stable") ?? n.members[0];
}
function description(n: Component) {
  return [
    n.name + " · " + n.role,
    n.decisions + " branches or loops",
    n.callers + " callers · " + n.degree + " local targets",
    ...n.libraries.keys(),
    n.unknown ? n.unknown + " unresolved calls" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
export function BehaviorGraph(props: Props) {
  const { files, links, before, hidden } = props;
  const cached = cache.get(files);
  const [result, set] = useState<Recovery | null | undefined>(() =>
    cached?.hidden === hidden ? cached.result : undefined,
  );
  useEffect(() => {
    if (cache.get(files)?.hidden === hidden) return;
    set(undefined);
    const worker = new Factory();
    worker.onmessage = (e) => {
      cache.set(files, { hidden, result: e.data });
      set(e.data);
      worker.terminate();
    };
    worker.onerror = () => set(null);
    const imports = (g: Input["links"]) =>
      g.map((list, i) =>
        list.filter(
          (e) =>
            e.from === i &&
            /^(imports|test import|includes|header)/.test(e.label),
        ),
      );
    worker.postMessage({
      files: files.map(
        ({ path, status, symbols, before, calls, aliases, prior }) => ({
          path,
          status,
          symbols,
          before,
          calls,
          aliases,
          prior: prior && { calls: prior.calls, aliases: prior.aliases },
        }),
      ),
      links: imports(links),
      before: imports(before),
      hidden,
    });
    return () => worker.terminate();
  }, [files, links, before, hidden]);
  return result ? (
    <Explore {...props} result={result} />
  ) : (
    <section>
      <header className="graphBar">
        <button onClick={props.leave}>Files</button>
        {result === null
          ? "Unable to build behavior graph"
          : "Tracing calls across both revisions…"}
      </header>
    </section>
  );
}
function Explore({
  symbolScope,
  setSymbolScope,
  files,
  select,
  line,
  open,
  hover,
  setHover,
  leave,
  result,
}: Props & { result: Recovery }) {
  const { all, helpers } = symbolScope;
  const [hot, highlight] = useState<number | null>(null);
  const [query, search] = useState(""),
    [jump, locate] = useState<{ id: number }>();
  const map = useMemo(
    () => behavioralGraph(result, files, all, helpers),
    [result, files, all, helpers],
  );
  const { nodes, byFile } = map;
  const guide = useGuide();
  const [phase, setPhase] = useState("Diff");
  const [context, showContext] = useState(false);
  const marks = useMemo(() => {
    const byLine = new Map<string, number>();
    nodes.forEach((n, i) =>
      n.members.forEach((m) => {
        if (m.current) byLine.set(n.file + "+" + m.current.line, i);
        if (m.prior) byLine.set(n.file + "-" + m.prior.line, i);
      }),
    );
    const hits = new Map<number, NonNullable<ReturnType<typeof best>>>();
    const targets = new Map<object, number>();
    for (const [file, items] of guide?.byFile ?? []) {
      for (const mark of items) {
        const e = mark.edit;
        const id = byLine.get(
          file + (e.start ? "+" + e.start : "-" + e.oldStart),
        );
        if (id === undefined) continue;
        targets.set(e, id);
        if (!hits.has(id)) hits.set(id, mark);
      }
    }
    return { hits, targets };
  }, [guide?.byFile, nodes]);
  const request = guide?.request;
  useEffect(() => {
    const id = request && marks.targets.get(request.edit);
    if (id !== undefined) {
      locate({ id });
      setPhase("Diff");
    }
  }, [request, marks]);
  const present = (n: Component) =>
    phase === "Diff" || n.delta !== (phase === "After" ? "Removed" : "Added");
  const shown = (delta: string) =>
    phase === "Diff" || delta !== (phase === "After" ? "Removed" : "Added");

  const candidates = byFile.get(select) ?? [];
  const selected =
    (line > 0
      ? candidates.find((i) =>
          nodes[i].members.some(
            ({ current: s }) =>
              s && s.line <= line && (s.end ?? s.line) >= line,
          ),
        )
      : undefined) ??
    candidates.find((i) => nodes[i].delta !== "Stable") ??
    candidates[0] ??
    -1;
  const matches = useMemo(
    () =>
      query
        ? nodes.flatMap((n, i) =>
            [
              n.name,
              files[n.file].path,
              n.role,
              ...n.libraries.keys(),
              ...n.members.map((m) => (m.current ?? m.prior)!.name),
            ].some((s) => s.toLowerCase().includes(query.toLowerCase()))
              ? [i]
              : [],
          )
        : [],
    [nodes, files, query],
  );
  function choose(i: number, l?: number) {
    const n = nodes[i];
    const edit = marks.hits.get(i)?.edit;
    open(
      n.file,
      l ??
        (phase === "Before" && n.delta !== "Stable"
          ? 0
          : edit
            ? (edit.current?.line ?? 0)
            : (preferred(n).current?.line ?? 0)),
    );
  }
  function reset() {
    highlight(null);
    setHover(null);
    locate(undefined);
  }
  const tools = (
    <>
      <div className="phaseTabs">
        {["Before", "Diff", "After"].map((v) => (
          <button
            key={v}
            className="mode"
            aria-pressed={phase === v}
            onClick={() => setPhase(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <button
        className="mode"
        aria-pressed={context}
        onClick={() => showContext(!context)}
        title="Bring unchanged neighbors to full brightness"
      >
        Context
      </button>
      <button
        className="mode"
        aria-pressed={all}
        onClick={() => {
          setSymbolScope({ ...symbolScope, all: !all });
          reset();
        }}
        title="Include all indexed classes and functions"
      >
        All code
      </button>
      <button
        className="mode"
        aria-pressed={helpers}
        onClick={() => {
          setSymbolScope({ ...symbolScope, helpers: !helpers });
          reset();
        }}
        title="Include unchanged short shared helpers"
      >
        Helpers {map.helperCount}
      </button>
      <input
        value={query}
        aria-label="Find behavior"
        placeholder="Find symbol"
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches.length)
            locate({
              id: matches[
                (matches.indexOf(jump?.id ?? -1) + 1) % matches.length
              ],
            });
        }}
      />
      {query && (
        <button
          disabled={!matches.length}
          onClick={() =>
            locate({
              id: matches[
                (matches.indexOf(jump?.id ?? -1) + 1) % matches.length
              ],
            })
          }
        >
          {matches.length} →
        </button>
      )}
    </>
  );
  if (!nodes.length)
    return (
      <section>
        <header className="graphBar">{tools}</header>
        <p>
          No matching indexed behaviors. Try All code or{" "}
          <button onClick={leave}>return to Files</button>
        </p>
      </section>
    );
  return (
    <ClusterMap
      key={Number(all) + ":" + Number(helpers)}
      files={map.projected}
      links={map.links}
      cluster={map.cluster}
      feature={{
        title: (i) => nodes[i].name,
        shared: (i) => nodes[i].role === "Shared helper",
        tools,
        behavior: {
          phase,
          jump,
          proof: (a, b) => {
            const evidence = map.evidence
              .get(a + "-" + b)
              ?.filter((e) => shown(e.delta));
            if (!evidence?.length) return;
            const first = evidence[0];
            return {
              title: evidence
                .map(
                  (e) =>
                    e.delta +
                    " · " +
                    e.caller +
                    " → " +
                    e.target +
                    " · " +
                    files[e.file].path +
                    " L" +
                    (phase === "Before" ? e.baseLine : e.line),
                )
                .join("\n"),
              open: () =>
                open(
                  first.file,
                  phase === "Before" || first.delta === "Removed"
                    ? 0
                    : first.line,
                ),
            };
          },
          summary: (hub, group, tiny) => {
            const top = best(group.map((i) => marks.hits.get(i)));
            const focus = top && marks.targets.get(top.edit);
            const n = nodes[focus ?? hub],
              changed = group.filter((i) => nodes[i].delta !== "Stable").length;
            const calls = group.filter(
              (i) => nodes[i].role === "Orchestrator",
            ).length;
            return (
              <div
                className={"behaviorCard aggregate" + (tiny ? " tiny" : "")}
                style={{ borderTopColor: colors[n.role] ?? "#809dc4" }}
                title={description(n) + "\n" + files[n.file].path}
              >
                <Flag hit={top} />
                <small>
                  {tiny
                    ? group.length + " · " + changed + " Δ"
                    : group.length + " symbols · " + changed + " edited"}
                </small>
                <strong>{n.name}</strong>
                {!tiny && (
                  <span>
                    {calls} coordinators ·{" "}
                    {group.filter((i) => nodes[i].decisions).length} with
                    decisions
                  </span>
                )}
                <div className="roleMeter">
                  {["Orchestrator", "Decision", "Library call", "Other"].map(
                    (role) => {
                      const count = group.filter((i) => {
                        const r = nodes[i].role;
                        return role === "Other"
                          ? ![
                              "Orchestrator",
                              "Decision",
                              "Library call",
                            ].includes(r)
                          : role === r;
                      }).length;
                      return count ? (
                        <b
                          key={role}
                          style={{
                            flex: count,
                            background: colors[role] ?? "#647a99",
                          }}
                        />
                      ) : null;
                    },
                  )}
                </div>
              </div>
            );
          },
        },
      }}
      select={selected}
      hover={hot ?? (hover === null ? null : (byFile.get(hover)?.[0] ?? null))}
      setHover={(i) => {
        highlight(i);
        setHover(i === null ? null : (nodes[i]?.file ?? null));
      }}
      choose={choose}
      focus={(i) => choose(i)}
      overview={leave}
      card={(i, z, show) => {
        const n = nodes[i],
          roleColor = colors[n.role] ?? "#9bb6d7";
        const hit = marks.hits.get(i);
        const edit =
          request && marks.targets.get(request.edit) === i
            ? request.edit
            : hit?.edit;
        const members =
          z < 1.17
            ? []
            : n.members
                .filter((m) => shown(m.delta))
                .sort(
                  (a, b) =>
                    Number(a.delta === "Stable") - Number(b.delta === "Stable"),
                );
        return (
          <div
            className={
              "behaviorCard " +
              (z < 0.85 ? "distant " : "") +
              (n.delta === "Stable" && !context
                ? "contextNode "
                : "deltaNode ") +
              (hit && hit.rank <= 3 ? "hotNode" : "")
            }
            title={description(n) + "\n" + files[n.file].path}
            style={{
              borderTopColor: roleColor,
              borderLeftColor: ink(n.delta),
              opacity: present(n) ? undefined : 0.13,
            }}
          >
            <Flag hit={hit} />
            <small style={{ color: roleColor }}>
              {edit?.kind === "Combine" ? "Aggregation" : n.role}
              <b style={{ color: ink(n.delta) }}>{n.delta}</b>
            </small>
            <strong>{n.name}</strong>
            {z >= 1.17 ? (
              <div
                className="behaviorMembers"
                onWheelCapture={(e) => {
                  const el = e.currentTarget;
                  if (
                    el.scrollHeight > el.clientHeight &&
                    ((e.deltaY > 0 &&
                      el.scrollTop + el.clientHeight < el.scrollHeight - 1) ||
                      (e.deltaY < 0 && el.scrollTop > 0))
                  )
                    e.stopPropagation();
                }}
              >
                {edit && phase === "Diff" && edit.kind !== "Body" && (
                  <button
                    className="logicSnippet"
                    onClick={(e) => {
                      e.stopPropagation();
                      guide?.go(edit);
                    }}
                  >
                    <Comparison edit={edit} />
                  </button>
                )}
                {phase !== "After" &&
                  n.removedLibraries.map((lib) => (
                    <button
                      key={"old" + lib}
                      style={{ color: ink("Removed") }}
                      onClick={(e) => {
                        e.stopPropagation();
                        show(i, 0);
                      }}
                    >
                      − {lib}()
                    </button>
                  ))}
                {[...n.libraries]
                  .filter(
                    ([lib]) =>
                      phase !== "Before" || !n.addedLibraries.includes(lib),
                  )
                  .map(([lib, l]) => (
                    <button
                      key={lib}
                      style={{
                        color: n.addedLibraries.includes(lib)
                          ? ink("Added")
                          : undefined,
                      }}
                      title={lib}
                      onClick={(e) => {
                        e.stopPropagation();
                        show(i, n.delta === "Removed" ? 0 : l);
                      }}
                    >
                      {n.addedLibraries.includes(lib) ? "+ " : "↗ "}
                      {lib}()
                    </button>
                  ))}
                {members.map(({ prior, current, delta }, j) => (
                  <div key={j}>
                    {prior &&
                      current &&
                      delta === "Signature" &&
                      phase === "Diff" && (
                        <button
                          style={{ color: ink("Removed") }}
                          onClick={(e) => {
                            e.stopPropagation();
                            show(i, 0);
                          }}
                        >
                          − {prior.signature}
                        </button>
                      )}
                    <button
                      key={j}
                      title={(current ?? prior)!.signature}
                      style={{ color: ink(delta) }}
                      onClick={(e) => {
                        e.stopPropagation();
                        show(i, phase === "Before" ? 0 : (current?.line ?? 0));
                      }}
                    >
                      {delta === "Removed"
                        ? "− "
                        : delta === "Added"
                          ? "+ "
                          : delta === "Stable"
                            ? ""
                            : "~ "}
                      {
                        (phase === "Before" ? prior : (current ?? prior))!
                          .signature
                      }
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <>
                {edit && edit.kind !== "Body" && phase === "Diff" ? (
                  <Comparison edit={edit} />
                ) : (
                  <span>
                    {phase !== "Diff"
                      ? ((phase === "Before"
                          ? edit?.prior?.text
                          : edit?.current?.text) ??
                        (phase === "Before"
                          ? n.members.find((m) => m.prior)?.prior?.signature
                          : n.members.find((m) => m.current)?.current
                              ?.signature))
                      : n.libraries.size
                        ? "↗ " + [...n.libraries.keys()].slice(0, 2).join(", ")
                        : n.decisions
                          ? n.decisions +
                            (n.decisions === 1 ? " decision" : " decisions")
                          : n.callers + " callers · " + n.degree + " targets"}
                  </span>
                )}
                <small>
                  {edit && z < 0.85 ? label(edit) : basename(files[n.file])}
                </small>
              </>
            )}
          </div>
        );
      }}
    />
  );
}
