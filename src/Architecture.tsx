import { useState, useMemo, useRef } from "react";
import { index, type FileInfo } from "./model";
import { atBase, compareEdges, type Link } from "./architecture";
export function Architecture({
  files,
  links,
  select,
  open,
  hidden,
}: {
  files: FileInfo[];
  links: Link[][];
  select: number;
  open: (i: number) => void;
  hidden: Set<number>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [show, set] = useState(false),
    [filter, search] = useState(""),
    [mode, switchTo] = useState("Changes");
  const rows = useMemo(() => {
    if (!show) return [];
    const before = index(atBase(files));
    const list =
      mode === "Changes"
        ? compareEdges(before, links)
        : (mode === "Before" ? before : links).flatMap((edges, i) =>
            edges.filter((e) => e.from === i).map((e) => ({ ...e, delta: "" })),
          );
    return list.filter((e) => !hidden.has(e.from) && !hidden.has(e.to));
  }, [show, files, links, hidden, mode]);
  const visible = rows.filter((e) =>
    [files[e.from].path, files[e.to].path, e.label].some((s) =>
      s.toLowerCase().includes(filter.toLowerCase()),
    ),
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
        {files[i].path}
      </button>
    );
  }
  return (
    <>
      <button
        onClick={() => {
          set(true);
          ref.current?.showModal();
        }}
      >
        Architecture
      </button>
      <dialog className="inspect" ref={ref} onClose={() => set(false)}>
        <header>
          Inferred connections <div className="grow" />
          <button onClick={() => ref.current?.close()}>Close</button>
        </header>
        <p>
          Python, C++, ROS and file associations. Static inference can miss
          runtime connections.
        </p>
        {["Before", "Changes", "After"].map((m) => (
          <button
            key={m}
            className={mode === m ? "chosen" : ""}
            onClick={() => switchTo(m)}
          >
            {m}
          </button>
        ))}
        <input
          placeholder="File, topic or call"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <button onClick={() => search(filter ? "" : files[select].path)}>
          {filter ? "Clear" : "Selected file"}
        </button>
        <p>
          {visible.length} connections{" "}
          {visible.length > 300 && "· first 300 shown, refine your search"}
        </p>
        {visible.slice(0, 300).map(({ from, to, label, delta }, i) => (
          <div
            className="relation"
            key={i}
            style={{
              color:
                delta === "+" ? "var(--mint)" : delta ? "#fb8d96" : undefined,
            }}
          >
            <strong>{delta}</strong>
            {endpoint(from)}
            <code>→ {label} →</code>
            {endpoint(to)}
          </div>
        ))}
      </dialog>
    </>
  );
}
