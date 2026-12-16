import { useMemo, useState, useRef } from "react";
import { groupChanges, plan } from "./groups";
import type { Review } from "./model";
import type { Link } from "./architecture";
export function Groups({
  review,
  links,
  open,
  done,
}: {
  review: Review;
  links: Link[][];
  open: (i: number) => void;
  done: number[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [show, set] = useState(false);
  const groups = useMemo(
    () => (show ? groupChanges(review.files, links) : []),
    [show, review, links],
  );
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(plan(review, groups, links), null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "trace-stack.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <>
      <button
        onClick={() => {
          set(true);
          ref.current?.showModal();
        }}
      >
        Groups
      </button>
      <dialog className="inspect" ref={ref} onClose={() => set(false)}>
        <header>
          {groups.length} suggested groups
          <div className="grow" />
          <button className="review" onClick={download}>
            Export stack
          </button>
          <button onClick={() => ref.current?.close()}>Close</button>
        </header>
        <p>
          All changes, including hidden tests. Groups use calls, imports,
          interfaces and nearby files. Submodules export as single pins. Check
          dependencies and edit the JSON before creating branches.
        </p>
        <code>python3 trace_stack.py trace-stack.json</code>
        {groups.map((ids, k) => (
          <details key={k} open={k === 0} className="saved">
            <summary>
              {k + 1} · {review.files[ids[0]].path} ·{" "}
              {ids.filter((i) => done.includes(i)).length}/{ids.length} reviewed
            </summary>
            {ids.map((i) => (
              <button
                key={i}
                onClick={() => {
                  ref.current?.close();
                  open(i);
                }}
              >
                {review.files[i].path} ·{" "}
                {review.files[i].signals?.join(", ") || review.files[i].status}{" "}
                · +{review.files[i].stats?.join(" −")}
              </button>
            ))}
          </details>
        ))}
      </dialog>
    </>
  );
}
