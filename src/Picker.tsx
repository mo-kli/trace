import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Folder,
  GitBranch,
  FolderGit2,
  ArrowRight,
  ArrowUp,
  ArrowLeftRight,
  ChevronRight,
  Home,
} from "lucide-react";
import type { Review } from "./model";
type Entry = {
  name: string;
  id: string;
  date?: string;
  author?: string;
  subject?: string;
  kind?: string;
};
type Root = {
  path: string;
  head: string;
  parent: string;
  branch: string;
  super: string;
  modules: { name: string; path: string; available: boolean }[];
};
type Side = { repo: Root; ref: Entry };
type Folders = {
  path: string;
  parent?: string;
  home?: string;
  total: number;
  rows: { name: string; path: string; repo: boolean }[];
};
type Counts = { count: number; plus: number; minus: number };
type Stats = Counts & {
  partial?: boolean;
  breakdown?: ({ path: string } & (
    ({ available: true } & Counts) | { available: false }
  ))[];

  paths: string[];
  error?: string;
};
async function call<T>(
  op: string,
  args: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/picker", {
    method: "POST",
    headers: { "X-Trace": "picker", "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...args }),
    signal,
  });
  if (!response.ok)
    throw Error("Open Trace on localhost to browse local repositories.");
  const data = await response.json();
  if ("error" in data)
    throw Error(data.error || "Git could not resolve this selection.");
  return data;
}
const short = (s: string) => s.slice(0, 9);
const last = (s: string) => s.split(/[\\/]/).pop();
export function Picker({ review }: { review?: Review }) {
  const [visible, show] = useState(!review);
  return (
    <>
      {review && (
        <button
          className="repo"
          title="Choose repository and revisions"
          onClick={() => show(true)}
        >
          <Folder />
          {review.repo} ▾
        </button>
      )}
      {visible &&
        createPortal(
          <Chooser
            review={review}
            close={review ? () => show(false) : undefined}
          />,
          document.body,
        )}
    </>
  );
}
function Chooser({ review, close }: { review?: Review; close?: () => void }) {
  const [pair, pick] = useState<(Side | undefined)[]>([]),
    [side, edit] = useState(0),
    [joint, link] = useState(!review || review.root === review.baseRoot);
  const [dir, browse] = useState<string | null>(null),
    [path, type] = useState(""),
    [folders, list] = useState<Folders>();
  const [tab, mode] = useState("branches"),
    [query, search] = useState(""),
    [page, turn] = useState(0),
    [sub, tree] = useState("");
  const [rows, set] = useState<Entry[]>([]),
    [more, next] = useState(false),
    [hover, peek] = useState<Entry>();
  const [merge, toggle] = useState(false),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [stats, store] = useState<Record<string, Stats>>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const [a, b] = pair,
    current = pair[side],
    root = current?.repo.path,
    folder = dir !== null;
  function reset() {
    turn(0);
    search("");
    tree("");
    peek(undefined);
    set([]);
    warn("");
  }
  function folderAt(p: string) {
    reset();
    browse(p);
    type(p);
    list(undefined);
  }
  function switchSide(i: number) {
    reset();
    edit(i);
    browse(null);
    mode("branches");
  }
  async function useRoot(path: string, initial = false, both = joint) {
    wait(true);
    warn("");
    try {
      const repo = await call<Root>("root", { root: path });
      const left =
        initial && review && review.baseRoot !== repo.path
          ? await call<Root>("root", { root: review.baseRoot })
          : repo;
      const base = {
        repo: left,
        ref: {
          name:
            initial && review
              ? short(review.base)
              : repo.parent === repo.head
                ? "HEAD"
                : "HEAD^",
          id: initial && review ? review.base : repo.parent,
        },
      };
      const head = {
        repo,
        ref: {
          name: initial && review ? short(review.head) : repo.branch || "HEAD",
          id: initial && review ? review.head : repo.head,
        },
      };
      pick(initial || both || !a ? [base, head] : side ? [a, head] : [base, b]);
      switchSide(initial && review ? 1 : side);
    } catch (e) {
      if (initial) folderAt(".");
      else warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    dialog.current?.showModal();
    useRoot(review?.root || ".", true);
  }, []);
  useEffect(() => {
    if (!folder && !root) return;
    const c = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          if (folder) {
            const f = await call<Folders>(
              "folders",
              { root: dir, page, query },
              c.signal,
            );
            list(f);
            type((old) => (old === dir ? f.path : old));
            next((page + 1) * 50 < f.total);
          } else {
            const data = await call<{ rows: Entry[]; more: boolean }>(
              tab,
              { root, query, page, start: current?.ref.id, sub },
              c.signal,
            );
            set(data.rows);
            next(data.more);
          }
        } catch (e) {
          if (!c.signal.aborted) warn(String(e));
        }
      },
      query ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [dir, root, side, query, tab, page, current?.ref.id, sub]);
  const candidate = side && hover ? hover : b?.ref;
  const key = (id: string) =>
    JSON.stringify([a?.repo.path, a?.ref.id, b?.repo.path, id, merge]);
  const args = (id: string) => ({
    baseRoot: a?.repo.path,
    root: b?.repo.path,
    base: a?.ref.id,
    head: id,
    merge,
  });
  const queue = useRef<Entry[]>([]);
  useEffect(() => {
    if (folder || !a || !b || busy) return;
    const c = new AbortController();
    queue.current = [
      ...new Map(
        [b.ref, ...(side && tab !== "tree" ? rows : [])].map((r) => [r.id, r]),
      ).values(),
    ];
    async function pump() {
      while (queue.current.length && !c.signal.aborted) {
        const item = queue.current.shift()!,
          k = key(item.id);
        if (stats[k]) continue;
        try {
          const result = await call<Stats>("preview", args(item.id), c.signal);
          store((old) => ({ ...old, [k]: result }));
        } catch (e) {
          if (!c.signal.aborted)
            store((old) => ({
              ...old,
              [k]: { count: 0, plus: 0, minus: 0, paths: [], error: String(e) },
            }));
        }
      }
    }
    const timer = setTimeout(pump, 100);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [pair, merge, rows, folder, side, tab, busy]);
  function preview(row: Entry) {
    peek(row);
    queue.current.sort(
      (x, y) => Number(y.id === row.id) - Number(x.id === row.id),
    );
  }
  function choose(row: Entry) {
    if (!current) return;
    const updated = [...pair];
    updated[side] = { ...current, ref: row };
    pick(updated);
    if (!side) switchSide(1);
    else {
      peek(undefined);
      warn("");
    }
  }
  async function resolve() {
    try {
      const r = await call<{ id: string }>("resolve", { root, query });
      choose({ name: query, id: r.id });
    } catch (e) {
      warn(String(e));
    }
  }
  async function open() {
    if (!a || !b) return;
    wait(true);
    warn("");
    try {
      await call("open", {
        ...args(b.ref.id),
        range: [a.ref, b.ref]
          .map((r) => (r.author ? short(r.id) : r.name))
          .join(merge ? "..." : ".."),
      });
      location.reload();
    } catch (e) {
      warn(String(e));
      wait(false);
    }
  }
  const info = candidate && stats[key(candidate.id)];
  const selected = b && stats[key(b.ref.id)];
  return (
    <dialog
      className="inspect studio picker"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close?.();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <FolderGit2 />
        Local comparison
        <div className="grow" />
        <label>
          <input
            type="checkbox"
            checked={joint}
            onChange={(e) => {
              link(e.target.checked);
              if (e.target.checked && current)
                useRoot(current.repo.path, false, true);
            }}
          />{" "}
          Same repository
        </label>
        {close && (
          <button disabled={busy} onClick={close}>
            Close
          </button>
        )}
      </header>
      <div className="sides">
        {[0, 1].map((i) => (
          <div key={i} className={side === i ? "editing" : ""}>
            <button onClick={() => switchSide(i)}>
              <small>{i ? "Compare" : "Base"}</small>
              <b>{pair[i]?.ref.name || "Choose revision"}</b>
              <code>{short(pair[i]?.ref.id || "")}</code>
            </button>
            <button
              title={pair[i]?.repo.path}
              onClick={() => {
                edit(i);
                folderAt(pair[i]?.repo.path || ".");
              }}
            >
              <Folder />
              <span>{pair[i]?.repo.path || "Browse folders"}</span> ▾
            </button>
          </div>
        ))}
        <button
          title="Swap revisions"
          disabled={!b}
          onClick={() => {
            pick([b, a]);
            switchSide(1);
          }}
        >
          <ArrowLeftRight />
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      {folder ? (
        <div className="bar">
          <button
            title="Home"
            disabled={!folders?.home}
            onClick={() => folderAt(folders!.home!)}
          >
            <Home />
          </button>
          <button
            title="Parent folder"
            disabled={!folders?.parent}
            onClick={() => folderAt(folders!.parent!)}
          >
            <ArrowUp />
          </button>
          <input
            aria-label="Local folder"
            value={path}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") folderAt(path);
            }}
          />
          <button onClick={() => folderAt(path)}>Browse</button>
          <button
            className="review"
            disabled={busy}
            onClick={() => useRoot(path)}
          >
            Use repository
          </button>
        </div>
      ) : (
        <div className="bar">
          {["branches", "remote", "tags", "commits", "tree"].map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                mode(t);
                reset();
              }}
            >
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
          <input
            aria-label="Search revisions"
            placeholder={
              tab === "tree" ? "Filter directory" : "Filter or enter SHA…"
            }
            value={query}
            onChange={(e) => {
              search(e.target.value);
              turn(0);
              peek(undefined);
              warn("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query && tab !== "tree") resolve();
            }}
          />
          {tab !== "tree" && query && (
            <button onClick={resolve}>Resolve</button>
          )}
        </div>
      )}
      <div className="pickBody">
        <div className="options" onMouseLeave={() => peek(undefined)}>
          {folder ? (
            <>
              <input
                placeholder="Filter folders"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  turn(0);
                }}
              />
              {folders?.rows.map((d) => (
                <button key={d.path} onClick={() => folderAt(d.path)}>
                  {d.repo ? <FolderGit2 /> : <Folder />}
                  {d.name}
                  <div className="grow" />
                  {d.repo && <em>Git</em>}
                  <ChevronRight />
                </button>
              ))}
            </>
          ) : tab === "tree" ? (
            <>
              <button
                disabled={!sub}
                onClick={() => {
                  tree(sub.split("/").slice(0, -1).join("/"));
                  search("");
                  turn(0);
                }}
              >
                <ArrowUp />
                {sub || "Repository root"}
              </button>
              {rows.map((r) => (
                <button
                  key={r.name}
                  disabled={r.kind === "blob"}
                  onClick={() => {
                    const s = [sub, r.name].filter(Boolean).join("/");
                    if (r.kind === "commit") {
                      if (
                        !current?.repo.modules.some(
                          (m) => m.name === s && m.available,
                        )
                      ) {
                        warn(
                          "This submodule is not initialized in the current checkout.",
                        );
                        return;
                      }
                      useRoot(root + "/" + s);
                      return;
                    }
                    tree(s);
                    search("");
                    turn(0);
                  }}
                >
                  {r.kind === "tree" ? (
                    <Folder />
                  ) : r.kind === "commit" ? (
                    <FolderGit2 />
                  ) : null}
                  {r.name}
                  <small>
                    {r.kind === "commit" ? "Submodule" : short(r.id)}
                  </small>
                </button>
              ))}
            </>
          ) : (
            rows.map((r) => {
              const s = stats[key(r.id)];
              return (
                <button
                  key={r.name + r.id}
                  aria-pressed={
                    current?.ref.id === r.id &&
                    (tab === "commits" || current.ref.name === r.name)
                  }
                  onMouseEnter={() => preview(r)}
                  onFocus={() => preview(r)}
                  onClick={() => choose(r)}
                >
                  <GitBranch />
                  <span>
                    <b>{r.name}</b>
                    <small>
                      {short(r.id)} · {r.date} · {r.author || r.subject}
                    </small>
                  </span>
                  {!!side && (
                    <code>
                      {!s ? (
                        "…"
                      ) : s.error ? (
                        "Unavailable"
                      ) : (
                        <>
                          {s.partial && "Partial · "}
                          {s.count} {s.count === 1 ? "file" : "files"}　
                          <em>+{s.plus}</em> <i>−{s.minus}</i>
                        </>
                      )}
                    </code>
                  )}
                </button>
              );
            })
          )}
          {!folder && !rows.length && <p>No entries</p>}
          {(page > 0 || more) && (
            <div className="bar">
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Previous
              </button>
              {page + 1}
              <button disabled={!more} onClick={() => turn(page + 1)}>
                Next
              </button>
            </div>
          )}
        </div>
        <div className="peek">
          {folder ? (
            <>
              <small>LOCAL FOLDERS</small>
              <h3>{last(path) || path}</h3>
              <p>
                Browse one level at a time or paste an absolute path. Choose a
                trusted Git checkout.
              </p>
            </>
          ) : (
            <>
              <small>{side ? "COMPARE PREVIEW" : "BASE REVISION"}</small>
              <h3>
                {side ? candidate?.name : hover?.name || current?.ref.name}
              </h3>
              <p>{hover?.subject || hover?.author}</p>
              {!!side &&
                (!info ? (
                  <p>Computing diff…</p>
                ) : info.error ? (
                  <p>{info.error}</p>
                ) : (
                  <>
                    <strong>
                      {info.count} {info.count === 1 ? "file" : "files"}　
                      <em>+{info.plus}</em> <i>−{info.minus}</i>
                    </strong>
                    <div className="diffMeter">
                      <em style={{ flex: info.plus }} />
                      <i style={{ flex: info.minus }} />
                    </div>
                    {info.partial && (
                      <p className="partialPreview">
                        Partial total. Some pinned commits are unavailable
                        locally.
                      </p>
                    )}
                    {info.breakdown && info.breakdown.length > 1 && (
                      <div className="repoTotals">
                        <small>Direct changes by repository</small>
                        {info.breakdown.map((r) => (
                          <div key={r.path}>
                            <span>{r.path || "Root"}</span>
                            {r.available ? (
                              <code>
                                {r.count} {r.count === 1 ? "file" : "files"}　
                                <em>+{r.plus}</em> <i>−{r.minus}</i>
                              </code>
                            ) : (
                              <small className="partialPreview">
                                Unavailable
                              </small>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {info.paths.map((name) => (
                      <div className="previewPath" key={name} title={name}>
                        {name}
                      </div>
                    ))}
                    {info.count > 6 && <small>+ {info.count - 6} more</small>}
                  </>
                ))}
              {current?.repo.super && (
                <button onClick={() => useRoot(current.repo.super)}>
                  <ArrowUp />
                  Parent repository
                </button>
              )}
              {!!current?.repo.modules.length && <h4>Submodules</h4>}
              {current?.repo.modules.map((m) => (
                <button
                  key={m.path}
                  disabled={!m.available}
                  onClick={() => useRoot(m.path)}
                >
                  <FolderGit2 />
                  {m.name}
                  {!m.available && " · not initialized"}
                </button>
              ))}
            </>
          )}
        </div>
      </div>
      <header>
        <button aria-pressed={!merge} onClick={() => toggle(false)}>
          Direct
        </button>
        <button aria-pressed={merge} onClick={() => toggle(true)}>
          Merge base
        </button>
        <div className="grow" />
        <small>
          {selected && !selected.error
            ? (selected.partial ? "Partial · " : "") +
              selected.count +
              (selected.count === 1 ? " changed file" : " changed files")
            : ""}
        </small>
        <button
          className="review"
          disabled={busy || !selected || !!selected.error || folder}
          onClick={open}
        >
          {busy ? "Loading…" : "Open review"}
          <ArrowRight />
        </button>
      </header>
    </dialog>
  );
}
