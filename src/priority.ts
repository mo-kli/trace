import type { FileInfo, index } from "./model";
export function priority(
  files: FileInfo[],
  links: ReturnType<typeof index>,
  i: number,
) {
  const f = files[i];
  const reasons = [...(f.signals ?? [])];
  const message = f.path.endsWith(".msg");
  const consumers = new Set(
    links[i]
      .filter((e) => message || e.to === i)
      .map((e) => (e.from === i ? e.to : e.from)),
  );
  const untouched = [...consumers].filter((j) => !files[j].stats).length;
  const same = reasons.includes("Same syntax tree");
  const contract =
    f.path.endsWith(".msg") || reasons.includes("Declaration or decorator");
  if (f.path.endsWith(".msg")) reasons.unshift("ROS message");
  if (!reasons.length)
    reasons.push(f.status === "Modified" ? "Unclassified edit" : f.status);
  if (consumers.size)
    reasons.push(
      consumers.size +
        (message ? " linked" : " incoming") +
        (untouched ? ", " + untouched + " unchanged" : ""),
    );
  const rank = same
    ? 0
    : contract || reasons.includes("Decision logic")
      ? 3
      : reasons.includes("State, calls or outputs")
        ? 2
        : 1;
  return { i, reasons, rank, reach: consumers.size };
}

// These are lexical hints for navigating a patch, independent of file fingerprints.
export function hint(path: string, lines: string[]) {
  const code = lines.join("\n");
  if (path.endsWith(".msg")) return "Message";
  if (!/\.(pyi?|cpp|cc|cxx|hh?|hpp|hxx)$/.test(path)) return "";
  if (
    /\b(if|elif|case|while|except|catch|throw|raise|switch|assert)\b|[<>!=]=|&&|\|\|/.test(
      code,
    )
  )
    return "Logic?";
  if (
    /\b(class|struct|def|virtual|override|template|namespace)\b|^\s*@/m.test(
      code,
    )
  )
    return "Declaration?";
  if (/\b(return|yield|await|publish|emit|delete)\b/.test(code))
    return "Output?";
  if (/\b(import|include)\b/.test(code)) return "Dependency?";
  return "";
}
