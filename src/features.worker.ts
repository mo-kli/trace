import { features, units, type Unit } from "./features";
import type { FileInfo } from "./model";
self.onmessage = async ({
  data,
}: {
  data: { base: string; files: [number, FileInfo][] };
}) => {
  const changes: Unit[][] = [];
  let next = 0,
    done = 0;
  async function run() {
    while (next < data.files.length) {
      const k = next++,
        [i, f] = data.files[k];
      const response = await fetch(data.base + "/file/" + i);
      if (!response.ok) throw Error(f.path);
      const { source, patch } = await response.json();
      changes[k] = units(i, f, source, patch);
      if (++done % 10 === 0) self.postMessage({ done });
    }
  }
  try {
    await Promise.all([run(), run()]);
    self.postMessage({ rows: features(changes.flat()) });
  } catch {
    self.postMessage({ failed: true });
  }
};
