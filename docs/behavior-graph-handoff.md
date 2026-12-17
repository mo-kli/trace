# Trace · Behavior graph handoff

[Branch](https://github.com/mo-kli/trace/tree/feat/behavior-graph) · [Implementation diff](https://github.com/mo-kli/trace/compare/b14e482...6d4be19) · [Build guide](../README.md)

This handoff covers nine implementation commits from `main` at `b14e482` through `6d4be19`. The branch is ready for hands-on review. The main open question is whether reviewers can follow a change across a large, unfamiliar system without losing their place.

## What to try first

Start with `system-demo.sh`. The controller used to send a planned path directly to the motor. The new code checks the path first and raises an error if it is empty. The review question is **where did validation enter the path, and which existing components now depend on it?**

From the repository root, use Git, Node.js 22 with npm, Rust 1.88+ and a C/C++ toolchain. Build the frontend first because Cargo embeds it.

```sh
git fetch origin
git switch feat/behavior-graph
npm ci
npm run build
cargo build --locked
trace_bin="$PWD/target/debug/trace"
demo=$(./system-demo.sh)
(cd "$demo" && "$trace_bin" review main...HEAD)
```

Open the printed local URL. The demo creates its own temporary Git repository.

1. **Files** opens by default. Switch to **Behavior** and find Controller, Planner, Motor and Safety. Planner and Motor provide unchanged context.
2. Switch between **Before**, **Diff** and **After**. Positions should stay fixed. Follow the dashed result transfers from Planner to Motor before the edit and through Safety afterward. The demo showed 3 connections before, 6 in the combined diff and 5 after.
3. Choose **Decisions** beside the graph switch. Safety should stand out. Zoom in and inspect `Safety.check` and its new `if not path` guard. Click a method to open source. A removed interaction opens the file diff.
4. Return to **All changes**. Hover Planner to see possible dependents. Hover an individual connection for call-site evidence. Use **After** to exclude removed paths from the trace.

## Design decisions to preserve

- Keep **Files** as the default. **Behavior** adds classes and standalone functions to the same zoomable canvas. Methods appear inside class cards. Both views share the file list and code pane.
- Start with edited definitions, endpoints of changed interactions and one hop of neighbors. **Context** brightens stable neighbors. **All code** expands the scope. **Helpers** reveals folded, unchanged shared utilities. **Hide tests** applies to both graphs.
- Preserve the structural hub name when a group collapses. Show edit volume separately. The numbered **Top Edit** markers and ranking toolbar were tried and removed. Static analysis cannot establish which edit matters most to a reviewer.
- The old **Features** view and its worker that fetched every patch are gone. MCP check navigation remains in `QuestionMap.tsx`. Behavior runs locally without an agent, an MCP server or a ROS installation.

## Reading the graph

| Cue | Meaning |
| --- | --- |
| Amber bar | Brightness increases with detected edit count. Hover for counts. Collapsed groups combine their members’ edits. |
| Fork or merge symbol | A changed decision or an expression combining multiple inputs. A guard can match both. |
| Green, red or purple connection | Added, removed or mixed evidence on a bundled link. Dashed behavior links show a result passed between components. |
| Blue outline on hover | A potential dependent reachable through the displayed graph. Calls are followed back to callers and explicit result transfers forward to consumers. |
| Decisions, Aggregations, Interfaces, Outputs | Emphasize matching changes and dim other nodes without rearranging the graph. Use Files for ROS message fields. |

## Where to make changes

| Stage | Entry points under `src/` | Responsibility |
| --- | --- | --- |
| Git and parsing | `repository.rs`, `main.rs`, `logic.rs`, `model.ts` | Read committed blobs, extract Python and C++ symbols with Tree-sitter, retain revision-specific call and receiver evidence, and collect logic sites in changed blobs. |
| Relationship inference | `recovery.worker.ts`, `recovery.ts` | Resolve interactions separately per revision using imports, includes and receiver evidence. Compare members and edges and infer roles such as orchestrator, decision, shared helper or likely library boundary. |
| Behavior projection | `behaviorGraph.ts`, `BehaviorGraph.tsx` | Select visible symbols, map them to the shared graph format and retain original file IDs and call sites for navigation. |
| Logic comparison | `logic.ts`, `LogicGuide.tsx`, `logic.css` | Match definitions by scope, name, kind and occurrence. Cancel unchanged expressions, pair remaining sites by kind and expose unranked filters and hover tracing. |
| Shared graph | `app.tsx`, `architecture.ts`, `graph.ts`, `clusterScene.ts`, `ClusterMap.tsx` | Compare file links, group nodes, bundle edges and reuse one layout across behavior revisions. Small directed graphs use Dagre. Larger graphs use the existing zoom partitions. |

**Example of the inference boundary.** If `a = plan()` and `b = risk()` precede `score = a + b`, changing the expression to `a - b` can surface under Aggregations. The parser follows simple assignments within straight-line code and stops at control-flow boundaries. It records up to 64 logic sites per function per revision. Dynamic dispatch, aliasing, overloads, renamed definitions and reordered guards can produce missing or mismatched evidence. Check the patch before drawing conclusions.

## Separate change in Local comparison

Commit `abaedec` updates `picker.rs`, `repository.rs` and `Picker.tsx`. Branch previews now compare changed submodule pins recursively using Git raw diff and numstat data. Each row counts only that repository’s own files. The total excludes synthetic pointer edits and counts nested files once. Missing local commits produce an **Unavailable** row and a **Partial** total. Previewing skips unchanged submodules and does not fetch or switch branches.

## Verification and next work

At handoff, 64 JavaScript tests and 12 Rust tests passed. Earlier browser checks covered the controller demo and a changed aggregation and guard in both views. The picker and nested submodule integration checks also passed during implementation.

```sh
node --test tests/*.mjs
cargo test --locked
python3 tests/picker.py
python3 tests/submodules.py
```

The Python checks use the debug binary built above. To include the nested picker UI check, install Python Playwright and set `TRACE_BROWSER_TEST` to a Chromium executable.

1. **Validate scale first.** On a large Python/C++ comparison, measure time to first useful graph and zoom responsiveness with All code enabled. Record the revision pair, visible symbol count and hardware. The small demo provides no performance baseline.
2. **Check impact accuracy.** Collapsed groups and Diff can combine paths that never coexist in one revision. File-level topics and associations can also point in ambiguous directions. Compare Before and After at symbol level before treating a highlighted path as causal.
3. **Automate the browser walkthrough.** Preserve the fixture’s revision counts, stable positions, filter behavior and source jumps. Add a C++ fixture with an overloaded method and a changed caller before expanding inference.
