import type { FileInfo } from "./model";

export type Unit = {
  file: number;
  name: string;
  scope: string;
  module: string;
  question?: number;
  kind: "Question" | "Line" | "Function" | "Field" | "Hunk" | "File";
  line: number;
  offset: number;
  add: number;
  del: number;
  sample: string;
  refs: string[];
  edited: Set<string>;
};
export type Feature = { anchor: Unit; support: Unit[]; edited: Set<Unit> };

// Patch offsets count from the first @@ header, like the diff pane.
export function units(
  file: number,
  f: FileInfo,
  source: string,
  patch: string,
) {
  const lines = source.split("\n");
  const groups = new Map<string, Unit>();
  const scopes = new Map<Unit, [number, number]>();
  const old = f.status === "Deleted" ? f.symbols : f.before;
  function functions(symbols: FileInfo["symbols"], kind = "Function") {
    const list = symbols
      .filter((s) => s.kind === kind)
      .sort((a, b) => a.line - b.line);
    let pos = -1;
    const stack: typeof list = [];
    return (line: number) => {
      while (pos + 1 < list.length && list[pos + 1].line <= line)
        stack.push(list[++pos]);
      while (stack.length && (stack.at(-1)!.end ?? stack.at(-1)!.line) < line)
        stack.pop();
      return stack.at(-1);
    };
  }
  const before = functions(old),
    after = functions(f.symbols);
  const oldClass = functions(old, "Class"),
    newClass = functions(f.symbols, "Class");
  const module = f.path
    .replace(/\.[^.]+$/, "")
    .replace(/\/__init__$/, "")
    .replaceAll("/", ".");
  const imports = new Map<string, string>();
  if (/\.pyi?$/.test(f.path)) {
    for (const line of lines) {
      const m = line.match(
        /^\s*(?:from\s+([\w.]+)\s+)?import\s+([\w.]+)(?:\s+as\s+(\w+))?/,
      );
      if (m) imports.set(m[3] ?? m[2], (m[1] ? m[1] + "." : "") + m[2]);
    }
  }
  const bindings = new Map<Unit, Map<string, string>>();
  let a = 0,
    b = 0,
    hunk = 0,
    offset = -1;
  const config = /\.(yaml|yml|toml|json|ini)$/.test(f.path);
  for (const raw of patch.split("\n")) {
    const header = raw.match(/^@@ -(\d+).*?\+(\d+)/);
    if (header) {
      a = +header[1];
      b = +header[2];
      hunk++;
      offset++;
      continue;
    }
    if (!hunk) continue;
    offset++;
    if (raw[0] === " ") {
      a++;
      b++;
      continue;
    }
    if (!["+", "-"].includes(raw[0])) continue;
    const add = raw[0] === "+",
      line = add ? b++ : a++;
    const text = raw.slice(1).trim(),
      fn = (add ? after : before)(line);
    let field: string | undefined;
    if (f.path.endsWith(".msg")) field = text.match(/^[^#\s]+\s+(\w+)/)?.[1];
    else if (config) field = text.match(/^["']?([\w.-]+)["']?\s*[:=]/)?.[1];
    else if (fn?.name === "__init__")
      field = text.match(/^self\.(\w+)\s*[:=]/)?.[1];
    else if (!fn && /\.pyi?$/.test(f.path))
      field = text.match(/^([a-zA-Z_]\w*)\s*[:=]/)?.[1];
    else if (!fn)
      field = text.match(
        /^(?:[\w:<>]+\s+)*([a-zA-Z_]\w*)\s*(?::(?!:)|=(?!=)|;|\{)/,
      )?.[1];
    if (
      field &&
      /^(class|struct|namespace|if|else|return|pass|public|private|protected)$/.test(
        field,
      )
    )
      field = undefined;
    const kind = field ? "Field" : fn ? "Function" : "Hunk";
    const name = field ?? fn?.name.split("::").pop() ?? "Hunk " + hunk;
    const cls = (add ? newClass : oldClass)(line);
    const scope =
      fn?.name.split("::").slice(0, -1).join(".") || cls?.name || "";
    const key = JSON.stringify([kind, scope, name, fn?.name]);
    let u = groups.get(key);
    if (!u) {
      u = {
        file,
        scope,
        module,
        name,
        kind,
        line,
        offset,
        add: 0,
        del: 0,
        sample: text,
        refs: [],
        edited: new Set<string>(),
      };
      groups.set(key, u);
    }
    if (add && !u.add) {
      u.line = line;
      u.offset = offset;
      u.sample = text;
    }
    if (add) u.add++;
    else u.del++;
    if (fn && !bindings.has(u)) {
      const map = new Map<string, string>();
      const signature = fn.signature ?? "";
      for (const m of signature.matchAll(/\b(\w+)\s*:\s*([\w.]+)/g))
        map.set(m[1], m[2]);
      for (const m of signature.matchAll(
        /\b([\w:]+)\s*[*&]?\s+(\w+)\s*(?=[,)])/g,
      ))
        map.set(m[2], m[1].replaceAll("::", "."));
      bindings.set(u, map);
    }
    if (fn && !field && add) scopes.set(u, [fn.line, fn.end ?? line]);
    if (kind !== "Field") u.refs.push(...tokens(text));
  }
  for (const u of groups.values()) {
    function qualify(ref: string) {
      const parts = ref.split(".");
      if (parts[0] === "self" || parts[0] === "this") parts[0] = u.scope;
      else if (parts.length > 1)
        parts[0] = bindings.get(u)?.get(parts[0]) ?? parts[0];
      parts[0] = imports.get(parts[0]) ?? parts[0];
      return parts.filter(Boolean).join(".");
    }
    u.edited = new Set(u.refs.map(qualify));
    const range = scopes.get(u);
    if (range)
      for (let i = range[0]; i <= Math.min(range[1], lines.length); i++)
        u.refs.push(...tokens(lines[i - 1]));
    u.refs = [...new Set(u.refs.map(qualify))];
  }
  if (!groups.size)
    groups.set("fallback", {
      file,
      scope: "",
      module,
      name: f.path.split("/").pop()!,
      kind: "File",
      line: 0,
      offset: 0,
      add: 0,
      del: 0,
      sample: "No text hunks",
      refs: [],
      edited: new Set<string>(),
    });
  return [...groups.values()];
}
function tokens(line: string) {
  const clean = line
    .replace(/"[^"]*"|'[^']*'|(?:#|\/\/).*$/g, " ")
    .replace(/::|->/g, ".");
  return clean.match(/[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*/g) ?? [];
}
export function displayName(u: Unit) {
  return u.scope ? u.scope + "." + u.name : u.name;
}
export function features(all: Unit[]): Feature[] {
  const names = new Map<string, Unit | null>();
  function register(key: string, u: Unit) {
    names.set(key, names.has(key) && names.get(key) !== u ? null : u);
  }
  for (const u of all) {
    if (u.kind !== "Field" && u.kind !== "Function") continue;
    const path = (u.module + "." + displayName(u)).split(".");
    for (let i = 0; i < path.length; i++) register(path.slice(i).join("."), u);
    register(u.file + ":" + displayName(u), u);
  }
  function resolve(anchor: Unit, ref: string) {
    const local = anchor.file + ":";
    const keys = ref.includes(".")
      ? [local + ref, ref]
      : [local + anchor.scope + "." + ref, local + ref, ref];
    for (const key of keys) if (names.has(key)) return names.get(key);
    // An unknown receiver can still point to a unique changed field.
    const short = ref.split(".").pop()!;
    if (ref.startsWith(anchor.scope + ".") || /^[A-Z]/.test(ref)) return;
    return names.get(short);
  }
  const used = new Set<Unit>();
  const rows: Feature[] = [];
  for (const anchor of all) {
    if (anchor.kind === "Field" || anchor.kind === "File") continue;
    const support: Unit[] = [];
    const seen = new Set<Unit>(),
      edited = new Set<Unit>();
    for (const ref of anchor.refs) {
      const target = resolve(anchor, ref);
      if (!target || target === anchor) continue;
      if (anchor.edited.has(ref)) edited.add(target);
      if (seen.has(target)) continue;
      seen.add(target);
      used.add(target);
      support.push(target);
    }
    if (anchor.kind === "Function" || support.length)
      rows.push({ anchor, support, edited });
  }
  const anchors = new Set(rows.map((r) => r.anchor));
  for (const anchor of all)
    if (!used.has(anchor) && !anchors.has(anchor))
      rows.push({ anchor, support: [], edited: new Set() });
  return rows.sort(
    (a, b) =>
      Number(b.support.some((t) => b.edited.has(t))) -
        Number(a.support.some((t) => a.edited.has(t))) ||
      Number(!!b.support.length) - Number(!!a.support.length) ||
      b.anchor.add + b.anchor.del - a.anchor.add - a.anchor.del,
  );
}
