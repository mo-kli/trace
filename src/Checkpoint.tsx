import { useState, useRef, useMemo } from "react";
import type { Review } from "./model";
type Point = {
  head: string;
  paths: Record<string, string>;
  reviewed: string[];
};
export function Checkpoint({
  review,
  done,
  open,
  carry,
}: {
  review: Review;
  done: number[];
  open: (i: number) => void;
  carry: (ids: number[]) => void;
}) {
  const { files, base, repo, head } = review;
  const key = "trace:checkpoint:" + repo + ":" + base;
  const [old, set] = useState<Point | null>(() =>
    JSON.parse(localStorage.getItem(key) || "null"),
  );
  const ref = useRef<HTMLDialogElement>(null);
  const paths = useMemo(
    () =>
      new Map(files.flatMap((f, i) => (f.stats ? [[f.path, i] as const] : []))),
    [files],
  );
  const snapshot = useMemo(
    () =>
      Object.fromEntries(
        [...paths].map(([p, i]) => [
          p,
          JSON.stringify(files[i].revision ?? files[i].stats),
        ]),
      ),
    [paths, files],
  );
  const diff = useMemo(
    () =>
      old
        ? [...new Set([...Object.keys(old.paths), ...paths.keys()])].filter(
            (p) => snapshot[p] !== old.paths[p],
          )
        : [],
    [old, snapshot, paths],
  );
  const unchanged = useMemo(
    () =>
      old
        ? old.reviewed.flatMap((p) =>
            paths.has(p) && snapshot[p] === old.paths[p] ? [paths.get(p)!] : [],
          )
        : [],
    [old, snapshot, paths],
  );
  return (
    <>
      <button onClick={() => ref.current?.showModal()}>
        Checkpoint {old && diff.length > 0 ? "· " + diff.length : ""}
      </button>
      <dialog ref={ref} className="inspect">
        <header>
          Since checkpoint
          <div className="grow" />
          <button onClick={() => ref.current?.close()}>Close</button>
        </header>
        <p>
          One local checkpoint per repository name and base commit. Includes
          hidden tests. Saving replaces the previous checkpoint.
        </p>
        {old && (
          <>
            <p>
              {old.head.slice(0, 9)} → {head.slice(0, 9)} · {diff.length}{" "}
              changed paths
            </p>
            {old.head !== head && (
              <button
                onClick={() => carry([...new Set([...done, ...unchanged])])}
              >
                Carry over {unchanged.length} unchanged review marks
              </button>
            )}
          </>
        )}
        <button
          className="review"
          onClick={() => {
            const point = {
              head,
              paths: snapshot,
              reviewed: done.map((i) => files[i].path),
            };
            localStorage.setItem(key, JSON.stringify(point));
            set(point);
          }}
        >
          Save checkpoint
        </button>
        <div className="saved">
          {diff.map((p) => (
            <button
              key={p}
              disabled={!paths.has(p)}
              onClick={() => {
                ref.current?.close();
                open(paths.get(p)!);
              }}
            >
              {p} ·{" "}
              {!paths.has(p)
                ? "No longer in diff"
                : Object.hasOwn(old!.paths, p)
                  ? "Updated"
                  : "New"}
            </button>
          ))}
        </div>
      </dialog>
    </>
  );
}
