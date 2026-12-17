export type Chart = {
  steps: { line: number; kind: string; text: string }[];
  edges: [number, number, string][];
  entry: number;
};
function ordered(chart: Chart | null) {
  if (!chart) return [];
  return chart.steps
    .map((s, id) => ({
      ...s,
      id,
      targets: chart.edges.filter((e) => e[0] === id),
    }))
    .filter((s) => s.kind !== "Exit" && s.kind !== "Entry")
    .sort((a, b) => a.line - b.line || b.id - a.id);
}
export type Step = ReturnType<typeof ordered>[number];
// Tree-sitter charts are limited to 200 steps. Edit distance aligns statement
// replacements while keeping inserted guards separate from existing branches.
export function align(base: Chart | null, head: Chart | null) {
  const a = ordered(base),
    b = ordered(head);
  const cost = Array.from(
    { length: a.length + 1 },
    () => new Uint16Array(b.length + 1),
  );
  const penalty = (i: number, j: number) =>
    a[i].kind !== b[j].kind ? 3 : a[i].text === b[j].text ? 0 : 1;
  for (let i = a.length; i >= 0; i--)
    for (let j = b.length; j >= 0; j--)
      cost[i][j] =
        i === a.length
          ? b.length - j
          : j === b.length
            ? a.length - i
            : Math.min(
                cost[i + 1][j] + 1,
                cost[i][j + 1] + 1,
                cost[i + 1][j + 1] + penalty(i, j),
              );
  const pairs: { left?: Step; right?: Step }[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (
      i < a.length &&
      j < b.length &&
      cost[i][j] === cost[i + 1][j + 1] + penalty(i, j)
    )
      pairs.push({ left: a[i++], right: b[j++] });
    else if (i < a.length && cost[i][j] === 1 + cost[i + 1][j])
      pairs.push({ left: a[i++] });
    else pairs.push({ right: b[j++] });
  }
  const target = (s: Step, side: "left" | "right") =>
    s.targets.map(([, id, label]) => [
      label,
      id === 0 ? "exit" : pairs.findIndex((p) => p[side]?.id === id),
    ]);
  return pairs.map(({ left, right }) => ({
    left,
    right,
    changed:
      !left ||
      !right ||
      left.text !== right.text ||
      JSON.stringify(target(left, "left")) !==
        JSON.stringify(target(right, "right")),
  }));
}
