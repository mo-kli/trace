import type { FileInfo } from "./model";

export type Unit = {
  file: number;
  name: string;
  kind: "Function" | "Field" | "Hunk" | "File";
  line: number;
  offset: number;
  add: number;
  del: number;
  sample: string;
  refs: string[];
  edited: Set<string>;
};
export type Feature = { anchor: Unit; support: Unit[] };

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
  function functions(symbols: FileInfo["symbols"]) {
    const list = symbols
      .filter((s) => s.kind === "Function")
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
    const key = kind + ":" + name + ":" + (fn?.name ?? "");
    let u = groups.get(key);
    if (!u) {
      u = {
        file,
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
    if (fn && !field && add) scopes.set(u, [fn.line, fn.end ?? line]);
    if (kind !== "Field") u.refs.push(...tokens(text));
  }
  for (const u of groups.values()) {
    u.edited = new Set(u.refs);
    const range = scopes.get(u);
    if (range)
      for (let i = range[0]; i <= Math.min(range[1], lines.length); i++)
        u.refs.push(...tokens(lines[i - 1]));
    u.refs = [...new Set(u.refs)];
  }
  if (!groups.size)
    groups.set("fallback", {
      file,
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
  return line.replace(/(?:#|\/\/).*$/, "").match(/[a-zA-Z_]\w*/g) ?? [];
}
export function features(all: Unit[]): Feature[] {
  const byName = new Map<string, Unit | null>();
  for (const u of all)
    if (u.kind === "Field" || u.kind === "Function")
      byName.set(u.name, byName.has(u.name) ? null : u);
  const used = new Set<Unit>();
  const rows: Feature[] = [];
  for (const anchor of all) {
    if (anchor.kind === "Field" || anchor.kind === "File") continue;
    const support = anchor.refs.flatMap((name) => {
      const target = byName.get(name);
      if (!target || target === anchor) return [];
      used.add(target);
      return [target];
    });
    if (anchor.kind === "Function" || support.length)
      rows.push({ anchor, support });
  }
  const anchors = new Set(rows.map((r) => r.anchor));
  for (const anchor of all)
    if (!used.has(anchor) && !anchors.has(anchor))
      rows.push({ anchor, support: [] });
  return rows.sort(
    (a, b) =>
      Number(b.support.some((t) => b.anchor.edited.has(t.name))) -
        Number(a.support.some((t) => a.anchor.edited.has(t.name))) ||
      Number(!!b.support.length) - Number(!!a.support.length) ||
      b.anchor.add + b.anchor.del - a.anchor.add - a.anchor.del,
  );
}
