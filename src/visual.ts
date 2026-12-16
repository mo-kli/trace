import type { FileInfo } from "./model";

export const palette = {
  "ROS interface": "#c299ff",
  "ROS node": "#58dce6",
  Test: "#f2ad68",
  Header: "#9cacf8",
  C: "#78bfff",
  "C++": "#65a8ff",
  Python: "#f4d367",
  Config: "#e798c8",
  Other: "#9fb4ca",
};
export type Family = keyof typeof palette;
export const testPath =
  /(^|\/)(tests?\/|tests?_|conftest\.py$|test\.(py|cc|cpp|cxx)$)|[_.]tests?\./i;
export function family(f: FileInfo): Family {
  const type = fileType(f);
  if (type === "ROS interface") return type;
  if (f.topics.length) return "ROS node";
  return testPath.test(f.path) ? "Test" : type;
}
function fileType(f: FileInfo): Family {
  const path = f.path.toLowerCase();
  if (/\.(msg|srv|action|idl)$/.test(path)) return "ROS interface";
  if (/\.(h|hh|hpp|hxx)$/.test(path)) return "Header";
  if (path.endsWith(".c")) return "C";
  if (/\.(cpp|cc|cxx)$/.test(path)) return "C++";
  if (/\.pyi?$/.test(path)) return "Python";
  if (/\.(ya?ml|toml|json|xml|ini|cmake|launch)$|cmakelists\.txt$/.test(path))
    return "Config";
  return "Other";
}
export function summarize(files: FileInfo[], ids: number[]) {
  const counts = new Map<Family, number>();
  const roles = new Map<Family, number>();
  let add = 0,
    del = 0,
    binary = 0;
  for (const id of ids) {
    const f = files[id],
      key = fileType(f);
    if (testPath.test(f.path)) roles.set("Test", (roles.get("Test") ?? 0) + 1);
    if (f.topics.length)
      roles.set("ROS node", (roles.get("ROS node") ?? 0) + 1);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!f.stats) continue;
    const [a, d] = f.stats.map(Number);
    if (!Number.isFinite(a + d)) binary++;
    else {
      add += a;
      del += d;
    }
  }
  const mix = [...counts].sort((a, b) => b[1] - a[1]);
  const total = add + del;
  return {
    add,
    del,
    binary,
    mix,
    roles: [...roles].sort((a, b) => b[1] - a[1]),
    total,
    volume: Math.min(100, Math.log2(1 + total) * 10),
  };
}
// Screen pixels. One more band per doubling, capped for dense fan-in.
export const weight = (count: number) =>
  Math.min(7, 1.25 + Math.log2(Math.max(1, count)) * 1.12);
