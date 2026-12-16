# Trace review roadmap

Continue in order from the first unchecked item. Keep the Git-only workflow usable without an agent. Record verification and limitations here.

- [x] 1. Restore camera, selection and navigation history across Overview, Cluster, Focus and Flow.
- [x] 2. Resizable panes and faster diff navigation.
- [x] 3. Persistent bookmarks, progress and next unreviewed.
- [x] 4. Named clusters and better overview proportions.
- [x] 5. Compare inferred dependencies at base and head.
- [x] 6. Logical review groups with an exportable stack plan. Create cumulative local Git branches and optionally draft stacked PRs via gh. Preserve the source checkout and verify final tree equality.
- [x] 7. Highlight unchanged consumers of changed interfaces.
- [x] 8. Identify changes since the previous reviewed revision.
- [x] 9. Provide procedural evidence and PR drafts for every stack layer. Support optional coding-agent enrichment through MCP, with explicit publication.
Verified in Chromium on 400 files. Flow → Graph and Back restored 100% cluster zoom. Forward returned to Focus. History is in-session and does not restore the internal Flow step.
Steps 2–5. Pane width and stars survived reload, Next advanced progress on 401 files. Architecture uses a searchable edge comparison with clickable endpoints, tested for replaced calls. Layout uses the main file stem as cluster name.
Stack refinement verified with a 401-file Chromium export. 12 local layers reproduce HEAD. Tests cover a dirty index and branch collisions.

Step 9 verified over stdio with the Python MCP client. All three tools responded and the CLI preview combined notes with procedural evidence. No live GitHub publication was exercised. Run python3 tests/stack.py, node --test tests/*.mjs and cargo test --locked for local regressions.

Follow-up opportunities include preserving the internal Flow step, drawing added and removed edges directly on the canvas, richer grouping controls, TypeScript support and testing gh publication in a disposable repository.
Follow-up complete. MCP propose_groups supports overlapping checks and partial coverage. Browser import verified with two questions on different lines in app.tsx and a diff hunk jump.
MCP overlap hints implemented in stack_summary, review_overlaps and propose_groups. Run python3 tests/overlaps.py for file, line, dependency and ROS checks.
Feature graph delivered. Verified a shared typed field and distinct controls in Chromium, exact diff navigation, and paging/search on 401 files. Follow-up opportunities include scoped name resolution and overlaying MCP questions.
Scope-aware Features matching verified against equal method and field names, Python aliases, and typed C++ receivers. Browser test confirmed two separate edges and correct diff navigation.
MCP graph implemented. Verified export → MCP propose_groups → browser import, shared target navigation, synchronized question completion, independent file marks and switching back to inferred links. 46 frontend and 7 Rust tests passed.
Architecture now requires import/include evidence for call edges and groups connections by directory pair. Chromium verified an imported drive() and excluded unrelated vendor compile() and group() matches.
Groups defaults to at most eight batches and no more than the comparison commit count (minimum one). Detailed mode and stack export retain access to finer splits. Verified a single default batch on 401 files.
Features now uses a single multi-hop graph, compact small scenes and the shared cluster worker for larger maps. Verified 401 units collapsed into eight groups and MCP question navigation.
Local comparison picker implemented with separate roots, branches, remote-tracking refs, tags, commits, tree browsing, initialized submodules, direct and merge-base previews. Verified a cross-clone diff, annotated tag, submodule navigation and dirty checkout preservation. Run python3 tests/picker.py and TRACE_BROWSER_TEST=/usr/bin/chromium python3 tests/submodules.py after rebuilding. Focus Context retains explicitly labeled name-only candidates.
Fixed invalid dimensions and missing units for disconnected feature graphs. Chromium confirmed 1,000 isolated settings and a jump to line 1,000. Open design proposal: lazy component overview with scoped UML-style drill-downs. Full-review feature extraction remains expensive.
