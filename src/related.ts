import type { FileInfo } from "./model";

// A path fragment must identify a single target. An ambiguous fragment stays
// ambiguous even if a third file with the same basename is indexed later.
function register(table: Map<string, number>, key: string, id: number) {
  table.set(key, table.has(key) && table.get(key) !== id ? -1 : id);
}
function relative(dir: string[], path: string) {
  const parts = [...dir];
  for (const part of path.split("/")) {
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (part !== "." && part) parts.push(part);
  }
  return parts.join("/");
}
const header = /\.(h|hh|hpp|hxx)$/;
const source = /\.(cpp|cc|cxx)$/;
function stem(path: string) {
  return path.replace(/\.[^.\/]+$/, "");
}

export function related(files: FileInfo[]) {
  const exact = new Map<string, number>(),
    includes = new Map<string, number>(),
    modules = new Map<string, number>(),
    headers = new Map<string, number>();
  files.forEach(({ path, status }, i) => {
    if (status === "Deleted") return;
    exact.set(path, i);
    const parts = path.split("/");
    if (header.test(path)) {
      register(headers, stem(path), i);
      for (let n = 0; n < parts.length; n++)
        register(includes, parts.slice(n).join("/"), i);
    } else if (path.endsWith(".py")) {
      const py = stem(path)
        .replace(/\/__init__$/, "")
        .split("/");
      // Bare names are accepted at source roots only, not inside arbitrary packages.
      for (let n = 0; n < py.length; n++) {
        if (n === py.length - 1 && n > 0 && py[n - 1] !== "src") continue;
        register(modules, py.slice(n).join("."), i);
      }
    }
  });
  const edges: { from: number; to: number; label: string }[] = [];
  files.forEach(({ path, status, imports }, from) => {
    if (status === "Deleted") return;
    const targets = new Map<number, string>();
    function link(to: number | undefined, label: string) {
      if (to !== undefined && to >= 0 && to !== from) targets.set(to, label);
    }
    const parts = path.split("/"),
      name = parts.pop()!;
    if (path.endsWith(".pyi")) link(exact.get(path.slice(0, -1)), "type stub");
    if (path.endsWith(".py")) {
      const test = name.match(/^test_(.+)\.py$|^(.+)_test\.py$/);
      for (const mod of imports ?? []) {
        const dots = mod.match(/^\.+/)?.[0].length ?? 0;
        let to = modules.get(mod);
        if (dots) {
          if (dots > parts.length) continue;
          const target = [
            ...parts.slice(0, parts.length + 1 - dots),
            ...mod.slice(dots).split("."),
          ].join("/");
          to = exact.get(target + ".py") ?? exact.get(target + "/__init__.py");
        }
        link(to, test ? "test import" : "imports");
      }
      if (test && !targets.size) {
        const candidate = (test[1] ?? test[2]) + ".py";
        const dir = parts
          .filter((s) => s !== "tests" && s !== "test")
          .join("/");
        const paths = [
          ...new Set([
            [...parts, candidate].join("/"),
            [dir, candidate].filter(Boolean).join("/"),
          ]),
        ];
        const matches = paths.filter((p) => exact.has(p));
        if (matches.length === 1) link(exact.get(matches[0]), "test name");
      }
    }
    if (source.test(path) || header.test(path)) {
      for (const raw of imports ?? []) {
        const inc = raw.slice(1, -1);
        if (!header.test(inc)) continue;
        const local = raw.startsWith('"') ? relative(parts, inc) : undefined;
        const to =
          local && exact.has(local) ? exact.get(local) : includes.get(inc);
        link(
          to,
          source.test(path) && stem(inc.split("/").pop()!) === stem(name)
            ? "header"
            : "includes",
        );
      }
      if (source.test(path) && ![...targets.values()].includes("header")) {
        const direct = headers.get(stem(path));
        const mirror = headers.get(
          stem(path).replace(/(^|\/)src\//, "$1include/"),
        );
        link(direct ?? mirror, "header name");
      }
    }
    for (const [to, label] of targets) edges.push({ from, to, label });
  });
  return edges;
}
