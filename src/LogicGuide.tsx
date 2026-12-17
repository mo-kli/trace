import { createContext, useContext, useMemo, type ReactNode } from "react";
import { GitFork, GitMerge, Braces, LogOut } from "lucide-react";
import { logicEdits, matchesEdit, type Edit } from "./logic";
import type { FileInfo } from "./model";
import "./logic.css";

const kinds = [
  ["Decision", "Decisions", GitFork],
  ["Combine", "Aggregations", GitMerge],
  ["Signature", "Interfaces", Braces],
  ["Output", "Outputs", LogOut],
] as const;
export function Lens({
  value,
  set,
}: {
  value: string;
  set: (s: string) => void;
}) {
  return (
    <select
      className="logicLens"
      aria-label="Highlight changes"
      value={value}
      onChange={(e) => set(e.target.value)}
      title="Highlight matching edits without moving the graph. Fork = decision, merge = combined inputs. Brighter amber bars mean more changed sites. Green links are added, red removed, purple mixed. Hover a node to trace dependents."
    >
      <option value="">All changes</option>
      {kinds.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  );
}
const Guide = createContext<{ byFile: Map<FileInfo, Edit[]>; filter: string }>({
  byFile: new Map(),
  filter: "",
});
export const useGuide = () => useContext(Guide);
export function LogicGuide({
  files,
  changes,
  filter,
  children,
}: {
  files: FileInfo[];
  changes: number[];
  filter: string;
  children: ReactNode;
}) {
  const byFile = useMemo(
    () => new Map(changes.map((i) => [files[i], logicEdits(files[i], i)])),
    [files, changes],
  );
  const value = useMemo(() => ({ byFile, filter }), [byFile, filter]);
  return (
    <Guide.Provider value={value}>
      <section className="guidedGraph">{children}</section>
    </Guide.Provider>
  );
}
export function Signals({
  files,
  edits,
}: {
  files?: FileInfo[];
  edits?: Edit[];
}) {
  const { byFile, filter } = useGuide();
  const all = edits ?? files?.flatMap((f) => byFile.get(f) ?? []) ?? [];
  const sites = filter ? all.filter((e) => matchesEdit(e, filter)) : all;
  if (!sites.length) return filter ? <span className="noSignal" /> : null;
  const counts = kinds.map(
    ([key]) => sites.filter((e) => matchesEdit(e, key)).length,
  );
  const title = [
    sites.length + " changed site" + (sites.length === 1 ? "" : "s"),
    ...kinds.map(([, name], i) => (counts[i] ? name + " " + counts[i] : "")),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span
      className={"signalBand" + (filter ? " filtered" : "")}
      style={{
        backgroundColor:
          "rgba(255,182,91," +
          Math.min(0.94, 0.28 + 0.16 * Math.log2(1 + sites.length)) +
          ")",
      }}
      title={title}
    >
      {kinds.map(([key, name, Icon], i) =>
        counts[i] && (filter ? filter === key : i < 2) ? (
          <Icon key={key} aria-label={name} size={15} />
        ) : null,
      )}
    </span>
  );
}
export function label(e: Edit) {
  return e.kind === "Combine"
    ? "Aggregation"
    : e.kind === "Decision" &&
        Math.max(e.current?.inputs.length ?? 0, e.prior?.inputs.length ?? 0) > 1
      ? "Decision · multiple inputs"
      : e.kind;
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
