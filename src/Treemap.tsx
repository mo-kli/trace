import { useRef } from "react";
import { tiles, type Area } from "./components";
export function Treemap({
  areas,
  active,
  choose,
  enter,
  back,
  matches,
}: {
  areas: Area[];
  active: number;
  choose: (key: string) => void;
  enter: (a: Area) => void;
  back: () => void;
  matches: (i: number) => boolean;
}) {
  const last = useRef(0),
    wheel = useRef(0);
  const boxes = tiles(areas);
  return (
    <div
      className="heatTree"
      onWheel={(e) => {
        if (e.ctrlKey || Date.now() - last.current < 550) return;
        wheel.current += e.deltaY * (e.deltaMode === 1 ? 20 : 1);
        if (Math.abs(wheel.current) < 90) return;
        const tile = (e.target as HTMLElement).closest("button");
        if (wheel.current > 0) back();
        else if (tile) enter(areas[Number(tile.dataset.index)]);
        wheel.current = 0;
        last.current = Date.now();
      }}
    >
      {areas.map((a, i) => {
        const total = a.plus + a.minus,
          ratio = a.plus / (total || 1);
        return (
          <button
            key={a.name}
            data-index={i}
            style={{
              ...boxes[i],
              opacity: a.ids.some(matches) ? 1 : 0.22,
              background: !total
                ? "#1b2a3c"
                : ratio > 0.67
                  ? "#15413e"
                  : ratio < 0.33
                    ? "#482736"
                    : "#253851",
            }}
            title={
              a.name +
              " · " +
              a.ids.length +
              " files · +" +
              a.plus +
              " −" +
              a.minus
            }
            aria-pressed={i === active}
            onClick={() => choose(String(i))}
            onDoubleClick={() => enter(a)}
          >
            <strong>{a.name}</strong>
            <span>
              {a.changed.length} changed · {a.api} declaration edits
            </span>
            <b>
              <em>+{a.plus}</em> <i>−{a.minus}</i>
            </b>
            {total > 0 && (
              <div
                style={{
                  background:
                    "linear-gradient(to right,#56dabb " +
                    ratio * 100 +
                    "%,#ff8795 0)",
                }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
