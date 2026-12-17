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
    open(n.file, l ?? preferred(n).current?.line ?? 0);
  }
  function reset() {
    highlight(null);
    setHover(null);
    locate(undefined);
  }
  const tools = (
    <>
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
          jump,
          proof: (a, b) => {
            const evidence = map.evidence.get(a + "-" + b);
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
                    e.line,
                )
                .join("\n"),
              open: () =>
                open(first.file, first.delta === "Removed" ? 0 : first.line),
            };
          },
          summary: (hub, group, tiny) => {
            const n = nodes[hub],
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
        const members =
          z < 1.17
            ? []
            : n.members
                .slice()
                .sort(
                  (a, b) =>
                    Number(a.delta === "Stable") - Number(b.delta === "Stable"),
                );
        return (
          <div
            className={"behaviorCard " + (z < 0.85 ? "distant" : "")}
            title={description(n) + "\n" + files[n.file].path}
            style={{ borderTopColor: roleColor }}
          >
            <small style={{ color: roleColor }}>
              {n.role}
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
                {n.removedLibraries.map((lib) => (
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
                {[...n.libraries].map(([lib, l]) => (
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
                  <button
                    key={j}
                    title={(current ?? prior)!.signature}
                    style={{ color: ink(delta) }}
                    onClick={(e) => {
                      e.stopPropagation();
                      show(i, current?.line ?? 0);
                    }}
                  >
                    {delta === "Removed"
                      ? "− "
                      : delta === "Added"
                        ? "+ "
                        : delta === "Stable"
                          ? ""
                          : "~ "}
                    {(current ?? prior)!.signature}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <span>
                  {n.libraries.size
                    ? "↗ " + [...n.libraries.keys()].slice(0, 2).join(", ")
                    : n.decisions
                      ? n.decisions +
                        (n.decisions === 1 ? " decision" : " decisions")
                      : n.callers + " callers · " + n.degree + " targets"}
                </span>
                <small>{basename(files[n.file])}</small>
              </>
            )}
          </div>
        );
      }}
    />
  );
}
