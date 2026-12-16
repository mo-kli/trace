import { buildScene, type Input } from "./clusterScene";
let scene: ReturnType<typeof buildScene>;
self.onmessage = ({ data }: { data: Input | number }) => {
  if (typeof data === "number") self.postMessage(scene.project(data));
  else {
    scene = buildScene(data);
    self.postMessage({ layout: scene.layout, partition: scene.project(0) });
  }
};
