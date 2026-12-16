import { Explorer } from "./Explorer";
import { useMemo, useState, useRef } from "react";
import {
  compactGroups,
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
  const [fine, detail] = useState(false),
    [filter, search] = useState(""),
    [take, more] = useState(60);
  const batches = useMemo(
    () => (show ? groupChanges(review.files, links) : []),
    [show, review, links],
  );

  const groups = useMemo(
    () => (fine ? batches : compactGroups(batches, review.commits ?? 8)),
    [fine, batches, review],
  );
  const sections = useMemo(
    () =>
      groups
        .map((ids, k) => {
          const areas = new Map<string, number>();
          let add = 0,
            del = 0;
          for (const i of ids) {
            const f = review.files[i],
              area = f.path.split("/").at(-2) ?? f.path;
            areas.set(area, (areas.get(area) ?? 0) + 1);
            add += Number(f.stats?.[0]) || 0;
            del += Number(f.stats?.[1]) || 0;
          }
          const names = [...areas]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([name]) => name);
          return {
            key: String(k),
            title: k + 1 + " · " + names.join(" + "),
            subtitle:
              ids.filter((i) => done.includes(i)).length +
              " / " +
              ids.length +
              " reviewed",
            weight: ids.length,
            meta: (
              <>
                <em>+{add}</em> <i>−{del}</i>
              </>
            ),
            ids: ids.filter((i) =>
              review.files[i].path.toLowerCase().includes(filter.toLowerCase()),
            ),
          };
        })
        .filter((s) => s.ids.length),
    [groups, review, done, filter],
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
      <dialog
        className={agent ? "inspect" : "inspect studio"}
        ref={ref}
        onClose={() => set(false)}
      >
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
        <div className="bar">
          {!agent && (
            <>
              <button aria-pressed={!fine} onClick={() => detail(false)}>
                Overview
              </button>
              <button aria-pressed={fine} onClick={() => detail(true)}>
                Detailed · {batches.length}
              </button>
              <input
                placeholder="Find changed file"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            </>
          )}
          <label className="upload">
            Load MCP proposal{" "}
            <input
              hidden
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
        </div>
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
            <Explorer
              sections={sections}
              detail={(key) => {
                const ids = sections.find((s) => s.key === key)!.ids;
                return (
                  <>
                    {ids.slice(0, take).map((i) => {
                      const f = review.files[i];
                      return (
                        <button
                          key={i}
                          className="groupFile"
                          title={f.path}
                          onClick={() => {
                            ref.current?.close();
                            open(i);
                          }}
                        >
                          <b>
                            {done.includes(i) ? "✓ " : ""}
                            {f.path.split("/").pop()} <em>+{f.stats?.[0]}</em>{" "}
                            <i>−{f.stats?.[1]}</i>
                          </b>
                          <small>
                            {f.path} · {f.signals?.join(", ") || f.status}
                          </small>
                        </button>
                      );
                    })}
                    {ids.length > take && (
                      <button onClick={() => more(take + 60)}>
                        Show more · {ids.length - take}
                      </button>
                    )}
                  </>
                );
              }}
            />
            <small>
              {review.commits} commits · Export includes all files and hidden
              tests in the current grouping. Search only changes the display.
            </small>
          </>
        )}
      </dialog>
    </>
  );
}
