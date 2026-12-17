import type { FileInfo, Sym } from "./model";
import type { Link } from "./architecture";
export type Input = {
  files: FileInfo[];
  before: Link[][];
  links: Link[][];
  hidden: Set<number>;
};
type Member = { key: string; sym: Sym };
type Unit = {
  id: string;
  name: string;
  file: number;
  members: Member[];
  kind: string;
};
type Connection = {
  from: string;
  to: string;
  kind: "calls" | "passes result" | "constructs";
  caller: string;
  target: string;
  file: number;
  line: number;
};
type Target = { unit: Unit; member: string };
function snapshot(input: Input, base: boolean) {
  const { files, hidden } = input,
    graph = base ? input.before : input.links;
  const units = new Map<string, Unit>(),
    edges = new Map<string, Connection>();
  const defs = new Map<string, Target | null>(),
    owners = new Map<number, Target[]>();
  const register = (k: string, t: Target) =>
    defs.set(k, defs.has(k) ? null : t);
  const active = (f: FileInfo, i: number) =>
    !hidden.has(i) && f.status !== (base ? "Added" : "Deleted");
  files.forEach((f, file) => {
    if (!active(f, file)) return;
    const syms = base && f.status === "Modified" ? f.before : f.symbols;
    const stack: Sym[] = [],
      entries: Target[] = [],
      counts = new Map<string, number>();
    owners.set(file, entries);
    syms.forEach((sym, i) => {
      if (sym.kind === "Field") return;
      while (stack.length && (stack.at(-1)!.end ?? 0) < sym.line) stack.pop();
      const parts = sym.name.split("::"),
        member = parts.pop()!;
      if (sym.kind === "Class") stack.push(sym);
      const scope = stack.map((s) => s.name).join(".") || parts.join("::");
      const name = scope || member,
        kind = scope ? "Class" : "Function";
      const id = JSON.stringify([file, kind, name]);
      let unit = units.get(id);
      if (!unit) {
        unit = { id, file, name, kind, members: [] };
        units.set(id, unit);
      }
      const prefix = sym.kind + " " + member;
      const n = counts.get(id + prefix) ?? 0;
      counts.set(id + prefix, n + 1);
      unit.members.push({ key: prefix + " " + n, sym });
      const t = { unit, member };
      entries[i] = t;
      if (!scope || sym.kind === "Class") register(file + ":" + member, t);
      else register(file + ":" + scope + "." + member, t);
    });
  });
  const headers = new Map<number, number[]>();
  for (let i = 0; i < graph.length; i++)
    for (const e of graph[i]) {
      if (e.from === i && /^header/.test(e.label)) {
        if (!headers.has(e.to)) headers.set(e.to, []);
        headers.get(e.to)!.push(i);
      }
    }
  files.forEach((f, file) => {
    if (!active(f, file)) return;
    const imported = new Set<number>();
    for (const e of graph[file])
      if (
        e.from === file &&
        /^(imports|test import|includes|header)$/.test(e.label)
      ) {
        imported.add(e.to);
        for (const impl of headers.get(e.to) ?? []) imported.add(impl);
      }
    const lookup = new Map<string, Target | undefined>();
    function resolve(raw: string, owner: Unit) {
      let name = raw.replace(/::|->/g, ".");
      const field = name.replace(/^(self|this)\./, "").split(".");
      if (
        field.length === 2 &&
        (name.startsWith("self.") || !f.path.endsWith(".py"))
      ) {
        const types = new Set(
          owner.members[0]?.sym.bindings
            ?.filter(([key]) => key === field[0])
            .map(([, value]) => value),
        );
        if (types.size > 1) return;
        if (types.size === 1) name = [...types][0] + "." + field[1];
      }
      if (!/^[\w.]+$/.test(name)) return;
      const local = (k: string) => defs.get(file + ":" + k);
      if (/^(self|this)\./.test(name))
        return local(owner.name + "." + name.split(".").slice(1).join("."));
      if (
        owner.kind === "Class" &&
        !f.path.endsWith(".py") &&
        local(owner.name + "." + name)
      )
        return local(owner.name + "." + name);
      if (lookup.has(name)) return lookup.get(name);
      if (defs.has(file + ":" + name)) return local(name);
      let found: Target | undefined;
      for (const i of imported) {
        const mod = files[i].path.replace(/\.py$/, "").replaceAll("/", ".");
        const prefix = name.slice(0, name.lastIndexOf("."));
        const key =
          name.includes(".") && (mod === prefix || mod.endsWith("." + prefix))
            ? name.split(".").pop()
            : name;
        const candidate = defs.get(i + ":" + key);
        if (candidate === undefined) continue;
        if (!candidate || found) {
          found = undefined;
          break;
        }
        found = candidate;
      }
      lookup.set(name, found);
      return found;
    }
    const calls =
      base && f.status === "Modified" ? (f.prior?.calls ?? []) : f.calls;
    const entries = owners.get(file)!;
    for (const [key, i, line, raw, outer] of calls) {
      if (i === null || !entries[i]) continue;
      const origin = entries[i],
        target = resolve(raw ?? key, origin.unit);
      if (!target) continue;
      function connect(a: Target, b: Target, kind: Connection["kind"]) {
        const from = a.unit.id,
          to = b.unit.id;
        if (from === to) return;
        const caller = a.member,
          target = b.member;
        const id = JSON.stringify([from, to, kind, caller, target, file]);
        if (!edges.has(id))
          edges.set(id, { from, to, kind, caller, target, file, line });
      }
      connect(
        origin,
        target,
        target.unit.kind === "Class" && target.member === target.unit.name
          ? "constructs"
          : "calls",
      );
      const next = outer && resolve(outer, origin.unit);
      if (next) connect(target, next, "passes result");
    }
  });
  return { units, edges };
}
export function recover(input: Input) {
  const old = snapshot(input, true),
    now = snapshot(input, false);
  const edges = [...new Set([...now.edges.keys(), ...old.edges.keys()])].map(
    (key) => {
      const prior = old.edges.get(key),
        current = now.edges.get(key);
      return {
        ...(current ?? prior)!,
        delta: !prior ? "Added" : !current ? "Removed" : "Stable",
        baseLine: prior?.line,
      };
    },
  );
  const outgoing = new Map<string, Set<string>>(),
    incoming = new Set<string>();
  for (const e of edges)
    if (e.delta !== "Removed" && e.kind !== "passes result") {
      if (!outgoing.has(e.from)) outgoing.set(e.from, new Set());
      outgoing.get(e.from)!.add(e.to);
      incoming.add(e.to);
    }
  const nodes = [...new Set([...now.units.keys(), ...old.units.keys()])].map(
    (id) => {
      const a = old.units.get(id),
        b = now.units.get(id),
        u = (b ?? a)!;
      const left = new Map(a?.members.map((m) => [m.key, m.sym])),
        right = new Map(b?.members.map((m) => [m.key, m.sym]));
      const members = [...new Set([...right.keys(), ...left.keys()])].map(
        (k) => {
          const prior = left.get(k),
            current = right.get(k);
          return {
            prior,
            current,
            delta: !prior
              ? "Added"
              : !current
                ? "Removed"
                : prior.signature !== current.signature
                  ? "Signature"
                  : prior.bodyId !== current.bodyId
                    ? "Body"
                    : "Stable",
          };
        },
      );
      const delta = !a
        ? "Added"
        : !b
          ? "Removed"
          : members.some((m) => m.delta !== "Stable")
            ? "Modified"
            : "Stable";
      const degree = outgoing.get(id)?.size ?? 0;
      const role =
        degree >= 2
          ? "Orchestrator"
          : /^(main|__main__)$/.test(u.name)
            ? "Entry point"
            : degree && !incoming.has(id)
              ? "Root caller"
              : u.kind;
      return { ...u, role, delta, members };
    },
  );
  return { nodes, edges };
}
export type Recovery = ReturnType<typeof recover>;
