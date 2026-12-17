import { Signals } from "./LogicGuide";
import { useReactFlow } from "@xyflow/react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { palette, type Family, summarize } from "./visual";
import { basename, type FileInfo } from "./model";

const badges: Record<Family, [string, string]> = {
  "ROS interface": ["IDL", "ROS message, service or action definition"],
  "ROS node": ["ROS", "ROS node with detected topic activity"],
  Test: ["Test", "Test file"],
  Header: ["H", "C or C++ header"],
  "C++": ["C++", "C++ source"],
  C: ["C", "C source"],
  Python: ["Py", "Python source or type stub"],
  Config: ["Cfg", "Configuration or build file"],
  Other: ["File", "Other file type"],
};
export function TypeMark({ kind, group }: { kind: Family; group?: string }) {
  const [pos, place] = useState<DOMRect | null>(null);
  const [short, label] = badges[kind];
  const description = group ? label + " · " + group : label;
  return (
    <b
      className="typeMark"
      title=""
      aria-label={description}
      style={{ color: palette[kind] }}
      onMouseEnter={(e) => place(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => place(null)}
      onMouseDown={() => place(null)}
      onWheel={() => place(null)}
    >
      {short}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            className="typeHint"
            style={{
              left: Math.max(
                4,
                Math.min(pos.right + 5, window.innerWidth - 238),
              ),
              top:
                pos.bottom + 4 > window.innerHeight - 64
                  ? pos.top - 64
                  : pos.bottom + 4,
            }}
          >
            {label}
            {group && <small>{group}</small>}
          </div>,
          document.body,
        )}
    </b>
  );
}
export function SummaryCard({
  unit,
  f,
  count,
  stats,
  tiny,
}: {
  unit?: string;
  f: FileInfo;
  count: number;
  stats: ReturnType<typeof summarize>;
  tiny: boolean;
}) {
  const { mix, roles, add, del, volume, total, binary } = stats;
  const breakdown = [...mix, ...roles];
  const shown = roles.length ? [mix[0], roles[0]] : mix.slice(0, 2);
  const extra = breakdown.length - shown.length;
  const description = [
    f.path,
    breakdown.map(([key, n]) => n + " " + key).join(" · "),
    "+" + add + " −" + del + (binary ? " · " + binary + " binary" : ""),
  ].join("\n");
  return (
    <button
      aria-label={description}
      title={description}
      className={
        "summary " + (count > 1 ? "bundle " : "") + (tiny ? "glyph" : "")
      }
    >
      {!unit && count === 1 && <Signals files={[f]} />}
      <div className="composition">
        {mix.map(([key, n]) => (
          <i key={key} style={{ flex: n, background: palette[key] }} />
        ))}
      </div>
      {count > 1 ? (
        <>
          <div className="hubHeading">
            {!tiny && <strong>{unit ?? basename(f)}</strong>}
            <b>
              {count}
              {!tiny && (unit ? " units" : " files")}
            </b>
          </div>
          <div className="hubMix">
            {shown.map(([key, n]) => (
              <div key={key}>
                <TypeMark
                  kind={key}
                  group={n + " of " + count + (unit ? " units" : " files")}
                />
                <b>{n}</b>
              </div>
            ))}
            {extra > 0 && <small>+{extra}</small>}
          </div>
        </>
      ) : (
        <div className="summaryTitle">
          <TypeMark kind={mix[0][0]} />
          {!tiny && <strong>{unit ?? basename(f)}</strong>}
        </div>
      )}
      {!tiny && (
        <div className="summaryStats">
          <span>{count > 1 ? "Lines" : (roles[0]?.[0] ?? mix[0][0])}</span>
          <small>
            {binary && !total ? (
              "Binary"
            ) : (
              <>
                <em>+{add}</em> <i>−{del}</i>
              </>
            )}
          </small>
        </div>
      )}
      <div className="churn">
        <div style={{ width: volume + "%" }}>
          <i style={{ flex: add }} />
          <i style={{ flex: del }} />
        </div>
      </div>
    </button>
  );
}

export function ZoomBar({
  zoom,
  cluster = false,
}: {
  zoom: number;
  cluster?: boolean;
}) {
  const flow = useReactFlow();
  const stops = cluster
    ? [0.001, 0.05, 0.22, 0.53, 0.85, 1.17, 1.55, 2.2]
    : [0.03, 0.32, 0.53, 0.85, 1.17, 1.55, 3.2];
  const stage =
    zoom > 1.55
      ? "Code"
      : zoom > 1.17
        ? "Symbols"
        : zoom >= 0.85
          ? "Files"
          : zoom >= 0.5
            ? "Names"
            : "Map";
  const i = Math.max(0, stops.filter((z) => zoom >= z).length - 1);
  const value =
    i === stops.length - 1
      ? i
      : i + (zoom - stops[i]) / (stops[i + 1] - stops[i]);
  const readout =
    (zoom < 0.01 ? (zoom * 100).toFixed(1) : Math.round(zoom * 100)) + "%";
  return (
    <label className="zoomBar">
      <span>
        {stage}
        <b>{readout}</b>
      </span>
      <input
        aria-label="Graph zoom"
        aria-valuetext={stage + " " + readout}
        type="range"
        min={0}
        step={0.01}
        max={stops.length - 1}
        value={value}
        style={{
          background: `linear-gradient(to right,var(--mint) ${(value * 100) / (stops.length - 1)}%,#43536b 0)`,
        }}
        onChange={(e) => {
          const v = +e.target.value,
            k = Math.min(Math.floor(v), stops.length - 2);
          flow.zoomTo(stops[k] + (v - k) * (stops[k + 1] - stops[k]));
        }}
      />
    </label>
  );
}
