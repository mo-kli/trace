import type { FileInfo } from "./model";

type Candidate = { file: number; line: number; field: string; reason: string };

// This is a review hint: we know the file advertises the message type and
// accesses a member with this name. We cannot prove the receiver's type.
export function impact(files: FileInfo[], i: number): Candidate[] {
  const message = files[i];
  if (!message?.path.endsWith(".msg") || message.status === "Added") return [];
  const removed = message.status === "Deleted";
  const old = removed ? message.symbols : message.before;
  const current = new Map(
    (removed ? [] : message.symbols).map((s) => [s.name, s.signature]),
  );
  const hazards = new Map<string, string>();
  for (const { name, signature } of old) {
    // ROS constants are represented as NAME=value by the lightweight parser.
    if (name.includes("=")) continue;
    const next = current.get(name);
    if (next === undefined) hazards.set(name, "Field removed");
    else if (next !== signature) hazards.set(name, signature + " → " + next);
  }
  if (!hazards.size) return [];
  const filename = message.path.split("/").pop()!;
  const type = filename.slice(0, -4);
  // Topic metadata currently carries only the unqualified short name.
  if (
    files.some(
      (f, j) =>
        j !== i &&
        f.status !== "Deleted" &&
        f.path.split("/").pop() === filename,
    )
  )
    return [];
  const hits: Candidate[] = [];
  files.forEach((f, file) => {
    if (f.status === "Deleted" || !f.accesses?.length) return;
    if (
      !f.topics.some(
        ([role, t]) =>
          t === type && (role === "subscription" || role === "publisher"),
      )
    )
      return;
    const seen = new Set<string>();
    for (const [field, line] of f.accesses) {
      const reason = hazards.get(field);
      const key = line + ":" + field;
      if (!reason || seen.has(key)) continue;
      seen.add(key);
      hits.push({ file, line, field, reason });
    }
  });
  return hits;
}
