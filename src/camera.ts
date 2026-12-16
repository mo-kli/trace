import { createContext, useContext, useState } from "react";
import type { Viewport } from "@xyflow/react";
export type Camera = { view?: Viewport };
export const CameraContext = createContext<Camera>({});
export function useCamera() {
  const camera = useContext(CameraContext);
  const [initial] = useState(camera.view);
  return {
    initial,
    save: (v: Viewport) => {
      camera.view = v;
    },
  };
}
