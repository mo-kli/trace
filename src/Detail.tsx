import { Slices } from "./Slices";
import { Behavior } from "./Behavior";
import { useMemo, useState } from "react";
import { membersOf, propagation } from "./components";
import { basename, type FileInfo, type Sym } from "./model";
import type { Link } from "./architecture";
import "./detail.css";
export type DetailProps = {
  files: FileInfo[];
  focus: number;
  point: (i: number) => void;
  open: (i: number, line?: number) => void;
  view: string;
  links: Link[][];
  before: Link[][];
  hidden: Set<number>;
};
export function Detail(props: DetailProps) {
  const { files, focus, point, open, view, hidden } = props;
  const [q, search] = useState(""),
    [take, more] = useState(60);
  const ids = useMemo(
    () =>
      files.flatMap((f, i) =>
        !hidden.has(i) &&
        (q
          ? f.path.toLowerCase().includes(q.toLowerCase())
          : f.stats || i === focus)
          ? [i]
          : [],
      ),
    [files, focus, q, hidden],
  );
  const f = files[focus];
  return (
    <div className="detailBody">
      <aside>
        <input
          aria-label="Find file"
          placeholder="Search all visible files"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            more(60);
          }}
        />
        <small>
          {ids.length} {q ? "matches" : "files in review"}
        </small>
        {ids.slice(0, take).map((i) => (
          <button
            key={i}
            aria-pressed={i === focus}
            onClick={() => point(i)}
            title={files[i].path}
          >
            <b>{basename(files[i])}</b>
            <small>{files[i].path.split("/").slice(0, -1).join("/")}</small>
          </button>
        ))}
        {take < ids.length && (
          <button onClick={() => more(take + 60)}>Show more</button>
        )}
      </aside>
      <section key={focus + view}>
        {f && !hidden.has(focus) ? (
          <>
            <div className="detailTitle">
              <strong>{f.path}</strong>
              <button onClick={() => open(focus)}>
                {f.stats ? "Open diff" : "Open source"} →
              </button>
            </div>
            {view === "Slices" ? (
              <Slices {...props} />
            ) : view === "Behavior" ? (
              <Behavior {...props} />
            ) : view === "UML" ? (
              <Uml {...props} />
            ) : (
              <Routes {...props} />
            )}
          </>
        ) : (
          <p>Select a file to inspect.</p>
        )}
      </section>
    </div>
  );
}
function Uml({ files, focus, open }: DetailProps) {
  const f = files[focus],
    all = useMemo(() => membersOf(f), [f]);
  const [only, filter] = useState(false),
    [take, more] = useState(80);
  const list = all.filter((m) => !only || m.changed);
  const groups = new Map<string, typeof list>();
  for (const m of list.slice(0, take)) {
    const name = m.scope || "Module";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(m);
  }
  const sig = (s: Sym) =>
    s.signature + (s.kind === "Field" ? " " + s.name : "");
  return (
    <>
      <div className="bar">
        <button aria-pressed={only} onClick={() => filter(!only)}>
          Changed signatures only
        </button>
        <small>
          {all.filter((m) => m.changed).length} signature edits · {all.length}{" "}
          declarations
        </small>
      </div>
      <div className="umlGrid">
        {[...groups].map(([name, items]) => (
          <article key={name}>
            <h3>{name}</h3>
            {items.map(({ prior, current, changed }, k) => (
              <button key={k} onClick={() => open(focus, current?.line)}>
                {changed ? (
                  <>
                    {prior && <i>− {sig(prior)}</i>}
                    {current && <em>+ {sig(current)}</em>}
                  </>
                ) : (
                  sig(current!)
                )}
              </button>
            ))}
          </article>
        ))}
      </div>
      {!list.length && (
        <p>
          No matching declarations indexed. Open the diff to inspect
          implementation changes.
        </p>
      )}
      {list.length > take && (
        <button onClick={() => more(take + 80)}>More declarations</button>
      )}
      <p>
        UML-style compartments group indexed definitions. Select a signature for
        source or a removed member for the file diff.
      </p>
    </>
  );
}
function Routes({
  files,
  focus,
  point,
  open,
  before,
  links,
  hidden,
}: DetailProps) {
  const [out, flip] = useState(false),
    [depth, range] = useState(2),
    [base, rev] = useState(files[focus].status === "Deleted"),
    [take, more] = useState(40);
  const paths = useMemo(
    () => propagation(base ? before : links, focus, hidden, out, depth),
    [base, before, links, focus, hidden, out, depth],
  );
  return (
    <>
      <div className="bar">
        {["Incoming", "Outgoing"].map((s, i) => (
          <button key={s} onClick={() => flip(!!i)} aria-pressed={out === !!i}>
            {s}
          </button>
        ))}
        {["Before", "After"].map((s, i) => (
          <button key={s} onClick={() => rev(!i)} aria-pressed={base === !i}>
            {s}
          </button>
        ))}
        <select
          aria-label="Maximum hops"
          value={depth}
          onChange={(e) => range(+e.target.value)}
        >
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n} hops
            </option>
          ))}
        </select>
      </div>
      <p>
        {paths.length} reachable files ·{" "}
        {paths.filter((p) => !files[p.id].stats).length} unchanged. One shortest
        inferred path per file. Select a node to trace from it.
      </p>
      {paths.slice(0, take).map(({ steps, id }) => (
        <div className="routeRow" key={id}>
          <b>{basename(files[focus])}</b>
          {steps.map((e) => {
            const target = out ? e.to : e.from;
            return (
              <div key={target}>
                <code>
                  {e.label}
                  <br />
                  {out ? "────→" : "←────"}
                </code>
                <button
                  title={files[target].path}
                  onClick={() => point(target)}
                >
                  {basename(files[target])}
                  <small>{files[target].status}</small>
                </button>
              </div>
            );
          })}
          <button onClick={() => open(id)}>
            {files[id].stats ? "Diff" : "Source"} →
          </button>
        </div>
      ))}
      {paths.length > take && (
        <button onClick={() => more(take + 40)}>More paths</button>
      )}
    </>
  );
}
