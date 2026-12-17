import { SystemView } from "./SystemView";
import { Detail } from "./Detail";
import { ComponentView } from "./ComponentView";
import { useState, useMemo, useRef } from "react";
import { basename, type FileInfo } from "./model";
import { compareEdges, type Link } from "./architecture";
import { Explorer } from "./Explorer";
function area(path: string) {
  const parts = path.split("/");
  if (parts.length < 2) return "Root";
  return parts.slice(0, Math.min(parts.length - 1, 2)).join("/");
}
export function Architecture({
  files,
  links,
  before,
  select,
  open,
  hidden,
}: {
  files: FileInfo[];
  links: Link[][];
  before: Link[][];
  select: number;
  open: (i: number, l?: number) => void;
  hidden: Set<number>;
}) {
  const [focus, point] = useState(select);
  const [view, changeView] = useState("System");
  const ref = useRef<HTMLDialogElement>(null);
  const [show, set] = useState(false),
    [filter, search] = useState(""),
    [mode, switchTo] = useState("Changes"),
    [scope, limit] = useState("Touched"),
    [take, more] = useState(50);
  const rows = useMemo(
    () =>
      !show || view !== "Links"
        ? []
        : mode === "Changes"
          ? compareEdges(before, links)
          : (mode === "Before" ? before : links).flatMap((edges, i) =>
              edges
                .filter((e) => e.from === i)
                .map((e) => ({ ...e, delta: "" })),
            ),
    [view, show, links, before, mode],
  );
  const groups = useMemo(() => {
    const map = new Map<string, typeof rows>();
    const q = filter.toLowerCase().trim();
    for (const e of rows) {
      if (hidden.has(e.from) || hidden.has(e.to)) continue;
      if (scope === "Selected" && e.from !== select && e.to !== select)
        continue;
      if (scope === "Touched" && !files[e.from].stats && !files[e.to].stats)
        continue;
      const a = files[e.from].path,
        b = files[e.to].path;
      if (q && !(a + " " + b + " " + e.label).toLowerCase().includes(q))
        continue;
      const left = area(a),
        right = area(b),
        key = left === right ? left + " · internal" : left + " → " + right;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return map;
  }, [rows, files, hidden, scope, filter, select]);
  const sections = useMemo(
    () =>
      Array.from(groups, ([key, list]) => {
        const added = list.filter((e) => e.delta === "+").length;
        return {
          key,
          title: key,
          weight: list.length,
          subtitle:
            list.length +
            " links · " +
            new Set(list.flatMap((e) => [e.from, e.to])).size +
            " files",
          meta:
            mode === "Changes" ? (
              <>
                <em>+{added}</em> <i>−{list.length - added}</i>
              </>
            ) : null,
        };
      }).sort((a, b) => b.weight - a.weight),
    [groups, mode],
  );
  function endpoint(i: number) {
    return (
      <button
        title={files[i].path}
        onClick={() => {
          ref.current?.close();
          open(i);
        }}
      >
        <b>{basename(files[i])}</b>
        <small dir="rtl">
          {files[i].path.split("/").slice(0, -1).join("/")}
        </small>
      </button>
    );
  }
  return (
    <>
      <button
        onClick={() => {
          point(select);
          set(true);
          ref.current?.showModal();
        }}
      >
        Architecture
      </button>
      <dialog
        className="inspect studio archLab"
        ref={ref}
        onClose={() => set(false)}
      >
        <header>
          Architecture{" "}
          {[
            "System",
            "Map",
            "Matrix",
            "Treemap",
            "UML",
            "Impact",
            "Behavior",
            "Slices",
            "Links",
          ].map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => changeView(v)}
            >
              {v}
            </button>
          ))}{" "}
          <div className="grow" />
          <button onClick={() => ref.current?.close()}>Close</button>
        </header>
        {show && view === "System" ? (
          <SystemView
            {...{ files, links, before, hidden }}
            select={focus}
            detail={(i) => {
              point(i);
              changeView("Behavior");
            }}
            open={(i, l) => {
              ref.current?.close();
              open(i, l);
            }}
          />
        ) : show && ["UML", "Impact", "Behavior", "Slices"].includes(view) ? (
          <Detail
            {...{ view, files, links, before, hidden, focus, point }}
            open={(i, l) => {
              ref.current?.close();
              open(i, l);
            }}
          />
        ) : view === "Links" ? (
          <>
            <div className="bar">
              {["Before", "Changes", "After"].map((m) => (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => switchTo(m)}
                >
                  {m}
                </button>
              ))}
              <select
                aria-label="Connection scope"
                value={scope}
                onChange={(e) => limit(e.target.value)}
              >
                <option value="Touched">Changed files</option>
                <option value="Selected">Selected file</option>
                <option value="All">Entire repository</option>
              </select>
              <input
                placeholder="File, topic or call"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <Explorer
              sections={sections}
              detail={(key) => {
                const list = groups.get(key)!;
                return (
                  <>
                    {list
                      .slice(0, take)
                      .map(({ from, to, label, delta }, i) => (
                        <div className="edgeRow" key={i}>
                          {endpoint(from)}
                          <code
                            title={label}
                            style={{
                              color:
                                delta === "+"
                                  ? "var(--mint)"
                                  : delta
                                    ? "#fb8d96"
                                    : undefined,
                            }}
                          >
                            {delta} {label} →
                          </code>
                          {endpoint(to)}
                        </div>
                      ))}
                    {list.length > take && (
                      <button onClick={() => more(take + 50)}>
                        Show more · {list.length - take}
                      </button>
                    )}
                  </>
                );
              }}
            />
            <small>
              Inferred from imports, includes, related files and ROS endpoints.
              Select either file to inspect it.
            </small>
          </>
        ) : show ? (
          <ComponentView
            inspect={(i) => {
              point(i);
              changeView("UML");
            }}
            tree={view === "Treemap"}
            showMatrix={() => changeView("Matrix")}
            matrix={view === "Matrix"}
            {...{ files, before, links, select: focus, hidden }}
            open={(i, l) => {
              ref.current?.close();
              open(i, l);
            }}
          />
        ) : null}
      </dialog>
    </>
  );
}
