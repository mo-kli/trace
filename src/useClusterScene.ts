/// <reference types="vite/client" />
import WorkerFactory from "./cluster.worker?worker&inline";
import { useEffect, useRef, useState } from "react";
import {
  buildScene,
  type Input,
  type Layout,
  type Partition,
} from "./clusterScene";
import { latestLevel } from "./latest";

type Ready = { layout: Layout; partition: Partition };
export function useClusterScene(input: Input) {
  const [ready, setReady] = useState<Ready & { input: Input }>();
  const queue = useRef<ReturnType<typeof latestLevel<Partition>> | null>(null);
  useEffect(() => {
    let worker: Worker | undefined,
      disposed = false;
    function start(data: Ready, send: (level: number) => void) {
      if (disposed) return;
      queue.current = latestLevel(data.partition, send, (partition) => {
        if (!disposed) setReady({ ...data, input, partition });
      });
      setReady({ ...data, input });
    }
    function fallback() {
      if (disposed) return;
      worker?.terminate();
      const scene = buildScene(input);
      start({ layout: scene.layout, partition: scene.project(0) }, (level) => {
        if (!disposed) queue.current?.finish(scene.project(level));
      });
    }
    try {
      worker = new WorkerFactory();
      worker.onmessage = ({ data }: { data: Ready | Partition }) => {
        if (disposed) return;
        if ("layout" in data)
          start(data, (level) => worker!.postMessage(level));
        else queue.current?.finish(data);
      };
      worker.onerror = fallback;
      // Keep original IDs but avoid cloning unrelated files and their source metadata.
      const files: Input["files"] = [],
        links: Input["links"] = [];
      for (const i of input.members) {
        const f = input.files[i];
        files[i] = {
          ...f,
          before: [],
          accesses: [],
          imports: [],
          calls: f.calls.slice(0, 1),
          topics: f.topics.slice(0, 1),
        };
        links[i] = input.links[i];
      }
      worker.postMessage({
        members: input.members,
        files,
        links,
        compact: input.compact,
        behavior: input.behavior,
      });
    } catch {
      fallback();
    }
    return () => {
      disposed = true;
      worker?.terminate();
      queue.current = null;
    };
  }, [input]);
  return { ready: ready?.input === input ? ready : undefined, queue };
}
