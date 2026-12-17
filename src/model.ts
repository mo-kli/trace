import { related } from "./related";
export type Sym = {
  name: string;
  kind: string;
  line: number;
  end?: number;
  signature: string;
  decisions?: number;
  logic?: {
    kind: "Decision" | "Combine" | "Output";
    line: number;
    text: string;
    inputs: string[];
  }[];
  bodyId?: string;
  bindings?: [string, string][];
};
export type FileInfo = {
  path: string;
  status: string;
  stats: [string, string] | null;
  symbols: Sym[];
  before: Sym[];
  revision?: [string | null, string | null];
  prior?: Pick<FileInfo, "calls" | "topics" | "imports" | "aliases">;
  aliases?: [string, string][];
  importance?: number;
  imports?: string[];
  accesses?: [string, number][];
  signals?: string[];
  calls: [string, number | null, number, string?, string?][];
  topics: [string, string, string, number][];
};
export type Review = {
  modules: Record<
    string,
    { base: string | null; head: string | null; available: boolean }
  >;
  files: FileInfo[];
  title: string;
  repo: string;
  root?: string;
  baseRoot?: string;
  commits?: number;
  range: string;
  base: string;
  head: string;
};
export const basename = (f: FileInfo) => f.path.split("/").pop()!;
export const msg = (f: FileInfo) => f.path.endsWith(".msg");
export const title = (f: FileInfo) =>
  f.symbols.find((s) => s.kind === "Class")?.name ||
  basename(f).replace(/\.[^.]+$/, "");
export const kind = (f: FileInfo) =>
  msg(f)
    ? "ROS message"
    : f.topics.length
      ? "ROS node"
      : f.path.endsWith(".py")
        ? "Python module"
        : /\.(hpp|cpp|cc|cxx|h)$/.test(f.path)
          ? "C++ module"
          : "File";
export function index(files: FileInfo[], possible = false) {
  const links: { from: number; to: number; label: string }[] = [];
  const seen = new Set<string>();
  function link(from: number, to: number, label: string) {
    const key = JSON.stringify([from, to, label]);
    if (from !== to && !seen.has(key)) {
      links.push({ from, to, label });
      seen.add(key);
    }
  }
  const associations = related(files);
  const imports = new Set(
    associations
      .filter((e) => /^(imports|test import|includes|header)$/.test(e.label))
      .map((e) => e.from + ":" + e.to),
  );
  const symbols = new Map<string, number>(),
    publishers = new Map<string, number[]>();
  files.forEach((f, i) => {
    if (f.status === "Deleted") return;
    for (const name of new Set(
      msg(f) ? [title(f)] : f.symbols.map((s) => s.name.split("::").pop()!),
    )) {
      symbols.set(name, symbols.has(name) ? -1 : i);
    }
    for (const [role, , topic] of f.topics)
      if (role === "publisher") {
        if (!publishers.has(topic)) publishers.set(topic, []);
        publishers.get(topic)!.push(i);
      }
  });
  files.forEach((f, i) => {
    if (f.status === "Deleted") return;
    for (const [c] of f.calls) {
      const j = symbols.get(c);
      if (j != null && j >= 0) {
        if (imports.has(i + ":" + j)) link(i, j, c + "()");
        else if (
          possible &&
          !msg(files[j]) &&
          /\.py$/.test(files[j].path) === /\.py$/.test(f.path)
        )
          link(i, j, "Possible · " + c + "()");
      }
    }
    for (const [role, type, topic] of f.topics) {
      const j = symbols.get(type);
      if (j != null && j >= 0 && msg(files[j])) {
        if (role === "publisher") link(i, j, topic);
        else link(j, i, topic);
      } else if (role === "subscription")
        for (const p of publishers.get(topic) || []) link(p, i, topic);
    }
  });
  for (const { from, to, label } of associations) link(from, to, label);
  const adjacency = files.map(() => [] as typeof links);
  for (const edge of links) {
    adjacency[edge.from].push(edge);
    adjacency[edge.to].push(edge);
  }
  return adjacency;
}
