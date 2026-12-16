import { useMemo, useState, useRef } from "react";
import {
  groupChanges,
  plan,
  readProposal,
  type ReviewQuestion,
} from "./groups";
import type { Review } from "./model";
import type { Link } from "./architecture";
export type ProposalState = {
  proposal?: ReviewQuestion[];
  checked: Set<number>;
  toggleCheck: (k: number) => void;
};
export function Groups({
  proposal,
  checked,
  toggleCheck,
  load,
  graph,
  review,
  links,
  open,
  done,
}: ProposalState & {
  load: (q: ReviewQuestion[]) => void;
  graph: () => void;
  review: Review;
  links: Link[][];
  open: (i: number, line?: number) => void;
  done: number[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [show, set] = useState(false);
  const groups = useMemo(
    () => (show ? groupChanges(review.files, links) : []),
    [show, review, links],
  );

  const [error, warn] = useState("");
  const [agent, useAgentView] = useState(false);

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
          {agent && proposal && (
            <button
              className="review"
              onClick={() => {
                ref.current?.close();
                graph();
              }}
            >
              View on graph
            </button>
          )}
          {agent ? "Review questions" : groups.length + " suggested groups"}
          <div className="grow" />
          {!agent && (
            <button className="review" onClick={download}>
              Export stack
            </button>
          )}
          <button onClick={() => ref.current?.close()}>Close</button>
        </header>
        <label>
          Load MCP proposal{" "}
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              try {
                const data = readProposal(await file.text(), review);
                load(data);
                useAgentView(true);
                warn("");
              } catch (err) {
                warn(String(err));
              }
            }}
          />
        </label>
        {proposal && (
          <button onClick={() => useAgentView(!agent)}>
            {agent ? "Show Git groups" : "Show MCP proposal"}
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {agent && proposal ? (
          <>
            <p>
              Suggested checks can share files and lines. Checking one does not
              mark files reviewed or change the Git stack. Checkmarks last for
              this session.
            </p>
            {proposal.map(({ title, check: question, items }, k) => (
              <details key={"q" + k} className="saved" open={k === 0}>
                <summary>
                  {checked.has(k) ? "✓ " : ""}
                  {title} · {items.length}
                </summary>
                <p>{question}</p>
                <button
                  aria-pressed={checked.has(k)}
                  onClick={() => toggleCheck(k)}
                >
                  {checked.has(k) ? "Reopen check" : "Complete check"}
                </button>
                {items.map(({ id, line }, j) => (
                  <button
                    key={j}
                    onClick={() => {
                      ref.current?.close();
                      open(id, line);
                    }}
                  >
                    {review.files[id].path}
                    {line ? " · L" + line : ""}
                  </button>
                ))}
              </details>
            ))}
          </>
        ) : (
          <>
            <p>
              Heuristic starting point including hidden tests. Export stack to
              hand off to MCP or preview Git branches. Submodules export as
              single pins. Check dependencies before creating branches.
            </p>
            <code>python3 trace_stack.py trace-stack.json</code>
            {groups.map((ids, k) => (
              <details key={k} open={k === 0} className="saved">
                <summary>
                  {k + 1} · {review.files[ids[0]].path} ·{" "}
                  {ids.filter((i) => done.includes(i)).length}/{ids.length}{" "}
                  reviewed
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
                    {review.files[i].signals?.join(", ") ||
                      review.files[i].status}{" "}
                    · +{review.files[i].stats?.join(" −")}
                  </button>
                ))}
              </details>
            ))}
          </>
        )}
      </dialog>
    </>
  );
}
