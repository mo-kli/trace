import { BaseEdge, type EdgeProps } from "@xyflow/react";
type Point = { x: number; y: number };
function RoutedEdge({ data, markerEnd, style, label, labelStyle }: EdgeProps) {
  const { points, x, y } = data as { points: Point[]; x: number; y: number };
  // Dagre chooses the side of each card, including for feedback edges.
  const path = points
    .map((p, i) => (i ? "L" : "M") + p.x + " " + p.y)
    .join(" ");
  return (
    <BaseEdge
      path={path}
      markerEnd={markerEnd}
      style={style}
      label={label}
      labelX={x}
      labelY={y}
      labelStyle={
        labelStyle ?? { fill: "#bacce3", fontFamily: "monospace", fontSize: 12 }
      }
      labelBgStyle={{ fill: "#101722" }}
      labelBgPadding={[5, 3]}
    />
  );
}
export const edgeTypes = { routed: RoutedEdge };
