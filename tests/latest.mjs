import { test } from "node:test";
import assert from "node:assert/strict";
import { latestLevel } from "../src/latest.ts";
test("fast zoom replaces pending levels and drops stale replies", () => {
  const sent = [],
    shown = [];
  const q = latestLevel(
    { level: 0 },
    (k) => sent.push(k),
    (r) => shown.push(r.level),
  );
  q.request(1);
  q.request(2);
  q.request(3);
  assert.deepEqual(sent, [1]);
  q.finish({ level: 1 });
  assert.deepEqual(shown, []);
  assert.deepEqual(sent, [1, 3]);
  q.finish({ level: 3 });
  q.request(4);
  q.request(0);
  q.finish({ level: 4 });
  assert.deepEqual(shown, [3, 0]);
  q.request(3);
  assert.deepEqual(sent, [1, 3, 4]);
  assert.deepEqual(shown, [3, 0, 3]);
});
