import { useReactFlow } from "@xyflow/react";
import {
  Box,
  Radio,
  FlaskConical,
  FileCode2,
  Braces,
  Code2,
  SlidersHorizontal,
  File,
} from "lucide-react";
import { palette, type Family, summarize } from "./visual";
import { basename, type FileInfo } from "./model";

const shapes = {
  "ROS interface": Box,
  "ROS node": Radio,
  Test: FlaskConical,
  Header: FileCode2,
  "C++": Braces,
  Python: Code2,
  Config: SlidersHorizontal,
  Other: File,
};
export function TypeMark({ kind }: { kind: Family }) {
  const Icon = shapes[kind];
  return <Icon aria-label={kind} style={{ color: palette[kind] }} />;
}
export function SummaryCard({
  f,
  count,
  stats,
  tiny,
}: {
  f: FileInfo;
  count: number;
  stats: ReturnType<typeof summarize>;
  tiny: boolean;
}) {
  const { mix, add, del, volume, total, binary } = stats;
  const description = [
    f.path,
    mix.map(([key, n]) => n + " " + key).join(" · "),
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
      <div className="composition">
        {mix.map(([key, n]) => (
          <i key={key} style={{ flex: n, background: palette[key] }} />
        ))}
      </div>
      <div className="summaryTitle">
        <TypeMark kind={mix[0][0]} />
        {!tiny && <strong>{basename(f)}</strong>}
        {tiny && count > 1 && <b>{count}</b>}
      </div>
      {!tiny && (
        <div className="summaryStats">
          <span>{count > 1 ? count + " files" : mix[0][0]}</span>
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
    : [0.12, 0.32, 0.53, 0.85, 1.17, 1.55, 3.2];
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
