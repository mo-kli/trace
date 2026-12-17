import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight, Crosshair } from "lucide-react";
import { rankLogic, type Edit } from "./logic";
import type { FileInfo } from "./model";
import type { Link } from "./architecture";
import "./logic.css";
type Highlight = { edit: Edit; rank: number };
const Guide = createContext<{
  marks: Map<FileInfo, Highlight>;
  byFile: Map<number, Highlight[]>;
  request?: { edit: Edit };
  go: (edit: Edit) => void;
} | null>(null);
export const useGuide = () => useContext(Guide);
export function label(e: Edit) {
  return e.kind === "Combine"
    ? "Aggregation"
    : e.kind === "Decision" &&
        Math.max(e.current?.inputs.length ?? 0, e.prior?.inputs.length ?? 0) > 1
      ? "Decision · multiple inputs"
      : e.kind;
}
export function best(marks: (Highlight | undefined)[]) {
  let hit: Highlight | undefined;
  for (const m of marks) if (m && (!hit || m.rank < hit.rank)) hit = m;
  return hit;
}
export function Flag({ files, hit }: { files?: FileInfo[]; hit?: Highlight }) {
  const guide = useGuide();
  if (!guide) return null;
  const top = hit ?? best(files?.map((f) => guide.marks.get(f)) ?? []);
  if (!top || top.rank > 3) return null;
  return (
    <span
      className="logicFlag nopan"
      title={label(top.edit) + " · " + top.edit.name}
      onClick={(e) => {
        e.stopPropagation();
        guide.go(top.edit);
      }}
    >
      #{top.rank}
    </span>
  );
}
function expression(fact: NonNullable<Edit["current"]>) {
  return (
    fact.text + (fact.inputs.length ? "  ← " + fact.inputs.join(" + ") : "")
  );
}
export function Comparison({ edit }: { edit: Edit }) {
  return (
    <span className="logicPair">
      {edit.prior && (
        <i title={expression(edit.prior)}>− {expression(edit.prior)}</i>
      )}
      {edit.current && (
        <em title={expression(edit.current)}>
          {edit.kind === "Body" ? "~ " : "+ "}
          {expression(edit.current)}
        </em>
      )}
    </span>
  );
}
export function LogicGuide({
  files,
  changes,
  links,
  open,
  children,
}: {
  files: FileInfo[];
  changes: number[];
  links: Link[][];
  open: (i: number, l: number) => void;
  children: ReactNode;
}) {
  const data = useMemo(() => {
    const { ranked } = rankLogic(files, changes, links);
    const marks = new Map<FileInfo, Highlight>(),
      byFile = new Map<number, Highlight[]>();
    const seen = new Set<string>();
    let rank = 0;
    for (const edit of ranked) {
      const key = edit.file + "/" + edit.name;
      const mark = { edit, rank: seen.has(key) ? Infinity : ++rank };
      seen.add(key);
      if (!marks.has(files[edit.file])) marks.set(files[edit.file], mark);
      if (!byFile.has(edit.file)) byFile.set(edit.file, []);
      byFile.get(edit.file)!.push(mark);
    }
    return { marks, byFile, ranked };
  }, [files, changes, links]);
  const [request, set] = useState<{ edit: Edit }>();
  const [folded, fold] = useState(false);
  const { ranked } = data;
  const cursor = request ? ranked.indexOf(request.edit) : -1;
  const edit = ranked[Math.max(0, cursor)];
  function go(e: Edit) {
    set({ edit: e });
    open(e.file, e.current?.line ?? 0);
  }
  function advance(step: number) {
    go(
      ranked[
        ((cursor < 0 ? 0 : cursor) + step + ranked.length) % ranked.length
      ],
    );
  }
  return (
    <Guide.Provider
      value={{ ...data, request: cursor < 0 ? undefined : request, go }}
    >
      <section className="guidedGraph">
        {edit && (
          <div className={"logicGuide " + (folded ? "collapsed" : "")}>
            <button
              className="guideStart"
              title="Prioritize changed decisions and combined outputs, then incoming links. Tests and generated paths rank lower."
              onClick={() => {
                fold(false);
                go(ranked[0]);
              }}
            >
              <Crosshair />
              {cursor < 0 ? "Start here" : "Top edit"}
            </button>
            {!folded && (
              <button
                className="guideEdit"
                title={files[edit.file].path + " · " + edit.name}
                onClick={() => go(edit)}
              >
                <strong>
                  {label(edit)} · {edit.name}
                </strong>
                <Comparison edit={edit} />
              </button>
            )}
            {!folded && ranked.length > 1 && (
              <div className="guideStep">
                <button
                  aria-label="Previous logic edit"
                  onClick={() => advance(-1)}
                >
                  <ChevronLeft />
                </button>
                {Math.max(0, cursor) + 1}/{ranked.length}
                <button aria-label="Next logic edit" onClick={() => advance(1)}>
                  <ChevronRight />
                </button>
              </div>
            )}
            <button
              aria-label="Toggle logic guide"
              aria-expanded={!folded}
              onClick={() => fold(!folded)}
            >
              {folded ? "Show logic" : "−"}
            </button>
          </div>
        )}
        {children}
      </section>
    </Guide.Provider>
  );
}
