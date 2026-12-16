export function Divider({ side }: { side: "left" | "right" }) {
  const key = "trace-pane-" + side;
  function resize(x: number) {
    const n = Math.max(
      210,
      Math.min(innerWidth * (side === "left" ? 0.27 : 0.49), x),
    );
    document.documentElement.style.setProperty("--" + key, n + "px");
    localStorage.setItem(key, String(n));
  }
  return (
    <div
      role="separator"
      aria-label={"Resize " + side + " pane"}
      aria-orientation="vertical"
      tabIndex={0}
      className="divider"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize(side === "left" ? e.clientX : innerWidth - e.clientX);
      }}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          const x =
            e.currentTarget.getBoundingClientRect().left +
            (e.key === "ArrowLeft" ? -24 : 24);
          resize(side === "left" ? x : innerWidth - x);
        }
      }}
      onDoubleClick={() => {
        localStorage.removeItem(key);
        document.documentElement.style.removeProperty("--" + key);
      }}
    />
  );
}
for (const side of ["left", "right"]) {
  const key = "trace-pane-" + side,
    n = Number(localStorage.getItem(key));
  if (n > 0) document.documentElement.style.setProperty("--" + key, n + "px");
}
