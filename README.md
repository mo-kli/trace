# Trace

Review a committed Git change as a dependency graph alongside its patch. Start from a ROS message, follow the connections into unchanged consumers, and zoom into a class or function to inspect the implementation. Runs locally without an agent, hosted service or ROS installation.

![Trace showing a ROS obstacle message migration](docs/review.png)

## Build and try it

Use Git, Node.js 22 with npm, Rust 1.88+ with Cargo, and a C/C++ toolchain. Run the frontend build first. Cargo embeds its output in the executable.

```sh
npm ci
npm run build
cargo test --locked
cargo build --release --locked
trace_bin="$PWD/target/release/trace"
demo=$(./demo.sh)
(cd "$demo" && "$trace_bin" review main...HEAD)
```

Open http://127.0.0.1:4173 and stop the process with Ctrl+C. Set TRACE_PORT to use another port. The demo creates two commits in a fresh temporary directory. Its robotics snippets illustrate a migration, with an intentionally stale consumer. They are fixtures for analysis, not a deployable robot.

1. Select Obstacle.msg and inspect the removed radius field.
2. Turn on **Context** and follow the edge to monitor.py (SafetyMonitor). Its source still uses obstacle.radius even though the file is absent from the patch.
3. Double-click PathPlanner to reveal its methods. Choose update to jump to source, then follow margin() in Connections.
4. Switch to Diff, mark the file reviewed and reload. Progress is stored in this browser for the exact revision pair.

## Choose a local comparison

Run `trace --browse` from any directory and open the printed loopback address. In an existing review, click the repository name in the top bar. The folders belong to the computer running Trace. Use trusted local checkouts only.

1. Click the folder beneath Base. Navigate one directory at a time, or paste a local path and choose **Use repository**. Same repository applies that root to both sides. Turn it off to choose another checkout for Compare.
2. Select a base branch, local remote-tracking ref, tag or commit. Tree browses the selected revision. Commits follows its history. Enter a commit ID or revision such as `HEAD~3` in the search field and press Enter to resolve it directly.
3. Compare shows file counts and added/removed text lines for the current page. Hover or focus a candidate to preview changed paths. Choose Direct for tip-to-tip or Merge base for changes since the common ancestor.
4. Open review replaces the active comparison on this Trace server. Reload any other tabs. Run additional servers on separate ports for concurrent comparisons.

Click an initialized submodule in the side pane to browse its own refs and use Parent repository to go back. Root reviews expand the committed pins automatically. Git previews count a changed submodule pin as one path, so expanded review totals can differ. The picker reads committed objects only, including objects in a second local clone via Git alternates. It does not fetch, switch branches or stage files. Stack creation still requires both commits to be available in the checkout running the stack helper.

## Review interactions with System

**Architecture → System** starts with a changed class or function. Entry points are ranked by edits, changed interactions and coordination of other symbols. The sidebar also includes unchanged endpoints of changed links. Search by method, class or path to bring other indexed code into view.

- Solid arrows indicate calls or construction. Dashed arrows indicate a nested value transfer such as `motor.move(planner.plan(state))`. Use **Results only** to isolate these transfers.
- **Before**, **Diff** and **After** switch the visible interactions in a fixed layout. Node badges describe the full comparison. Select a node for evidence, then select a source line or a removed call's file diff. Double-click a node to center its neighborhood.
- The worker compares Tree-sitter definitions and direct calls for both revisions. A body edit means the body text changed, including comments and whitespace. An orchestrator calls or constructs at least two other nodes in the head revision. A root caller has outgoing links and no resolved incoming calls.
- Views are bounded to 12 nodes and 20 arrows. Dense roots use a five-node sample prioritizing changes. The inspector retains all resolved relationships, with repeated calls collapsed to the first site per relationship. Unresolved calls, dynamic dispatch, variable-mediated data flow and framework wiring may be missing. Same-class calls are folded into the class. The graph is static evidence and cannot establish runtime order.

Try the controller demo from the built checkout.

```sh
trace_bin="$PWD/target/release/trace"
demo=$(./system-demo.sh)
(cd "$demo" && "$trace_bin" review main...HEAD)
```

Open **Architecture → System → Results only**. Switch from **Before** to **After** to see how the new Safety check intercepts the path passed from Planner to Motor. Select Safety to inspect its check method.

## Try the architecture prototypes

Open **Architecture** on a comparison. The overview views use indexed declarations and inferred relationships touching changed files. Directory boundaries approximate components. Wide directories fold into alphabetical ranges of siblings. Select **Explore** to drill down and use the breadcrumb to return. Each level shows connections within that scope.

- **Map** draws up to 16 areas and prioritizes the 24 pairs with the most changed links. The inspector includes lower-ranked pairs. A selected pair can also appear on the map.
- **Matrix** shows every directed pair at the current level. Read across a row for outgoing relationships. Diagonal cells represent links within one area. Select a populated cell to inspect evidence or a row name to see changed declarations.
- **Before / Diff / After** on Map and Matrix switch the link set. The layout and card change totals stay fixed across revisions.
- **Treemap** sizes tiles by the square root of changed lines plus one, keeping small changes visible. Scroll up or double-click to move from areas through files to UML. Scroll down within the treemap to back out. This is stepped semantic zoom.
- **UML** groups indexed definitions by class or module and compares signatures. Choose a declaration to open source. Pairing uses name, enclosing class and occurrence, so reordered overloads or renames may look like replacements. C++ declarations without bodies and inheritance links have limited coverage.
- **Impact** traces one shortest incoming or outgoing path per reachable file up to four hops. Switch revisions to inspect former consumers. Reachability alone cannot establish breakage.
- **Behavior** aligns Python and C++ control-flow steps in source order using Tree-sitter. Compare guards, returns and branch destinations. Each chart is limited to 200 steps and each blob to 2 MB. Statement text is truncated at 240 characters. Alignment is approximate and nested compound statements can obscure changes.
- **Slices** proposes overlapping edits around a selected file. A worker examines up to 12 changed direct neighbors per batch. Call links receive extra weight. Shared counts and symbol resolution are local to the batch. A unique name in a batch can still refer to unrelated code elsewhere.
- **Links** retains the searchable before, changes and after lists with repository-wide scope available.

Signed link counts show added and removed relationships. Unsigned counts show unchanged relationships. An import and a call can count separately. File totals count lines. Click a file for its diff or a current declaration for its source. Unchanged neighbors can reveal stale callers. Static inference can miss runtime wiring and symbol coverage depends on the language.

For a small Python example run the following from the built checkout.

```sh
trace_bin="$PWD/target/release/trace"
demo=$(./architecture-demo.sh)
(cd "$demo" && "$trace_bin" review main...HEAD)
```

Look at the outgoing links from **orders** to see where receipt handling moved. Select **billing** and compare the two signatures for `charge`. The unchanged **reporting** caller still passes one argument. Select **card.py** in UML, then switch to Impact to find **renewals.py**. Behavior shows the new guard for negative payments. Slices connects the edited checkout and currency conversion functions to the payment change.

## Other review tools

Architecture → Links groups inferred links by directory pair. Cross-file calls need import or include evidence. Focus with Context enabled also shows weaker name matches labeled Possible. Groups shows at most eight batches by default, bounded by the comparison commit count with a minimum of one. Select Detailed for smaller dependency groups. Export uses the selected granularity, including hidden tests.

## Review a real branch or GitHub PR

Run the binary from anywhere inside a local checkout. Use two dots for a direct comparison, three for a merge-base comparison. Without arguments Trace compares HEAD^ to HEAD. It ignores uncommitted changes. Reopen the repository picker to select newer commits.

```sh
cd /path/to/your/repository
"$trace_bin" review main...HEAD
```

To review PR 184 targeting main on GitHub without switching branches, fetch the base and the pull request head. Substitute the actual remote, target and PR number.

```sh
git fetch origin main
git fetch origin refs/pull/184/head
"$trace_bin" review origin/main...FETCH_HEAD
```

Trace resolves the revisions once and reads trees and blobs directly with Git. Indexing uses git cat-file --batch. The patch comes from git diff with external diff drivers and text conversion disabled. Renames currently appear as deletion and addition. Use trusted local repositories. The read-only server binds to loopback and exposes both revisions to local clients. Do not forward its port publicly.

## Submodules

Run the same review command from the parent repository. Trace compares the exact commits pinned by each side, recursively. A **Submodule** badge and short commit IDs distinguish a module folder in the sidebar. Expand it to review individual files, or switch **Review files** to **All files** to browse unchanged dependencies. Search, graph links and review marks use paths relative to the parent repository.

- Added and removed modules compare against an empty tree. A pin update with identical file contents shows the folder and commit IDs without manufacturing a file diff.
- Trace uses local Git objects, including retained module stores after deinitialization. It does not check out the pinned commits or modify your worktrees. Local edits and the currently checked-out module branch are ignored.
- An **Unavailable** folder means Trace could not read the pinned trees. Missing content is excluded from counts and analysis. On a fresh trusted checkout, initialize with `git submodule update --init --recursive` before starting Trace. That Git command changes module checkouts. For an existing checkout, fetch missing revisions in the affected submodule and restart Trace. Shallow clones may need additional history.
- Module paths are matched literally. Moves appear as removal and addition. Each module needs both relevant revisions in one local object store. Nesting is limited to 32 levels.

After building with `cargo build --locked`, run `python3 tests/submodules.py` for local integration tests. To include browser checks, install Playwright for Python and set `TRACE_BROWSER_TEST` to a Chromium executable path.

## See the whole change

Use **Hide tests** in the review header to filter the graph, file lists, search, connections and review progress. The number in parentheses counts changed test files. Trace infers tests from paths such as `tests/`, `test_*.py`, `*_test.cpp` and `conftest.py`. Review marks survive toggling. Tests are visible by default.

Multi-file reviews start in Overview. Press **O** or choose **Overview** to see all changed files across the repository and its submodules. Each cluster groups changed files connected by inferred links, ignoring direction. Unchanged intermediaries do not merge clusters. A separate list includes unlinked files. For groups above 32 files, the diagram becomes a grid of status marks, one per file.

[Overview screenshot](docs/overview.png) · [Inline edits screenshot](docs/zoom.png)

Click a file in Overview, a cluster or the sidebar to open its diff and fit its local Focus graph. Hover to read full paths. The meter shows relative edit volume on a logarithmic scale with green additions and red deletions. Exact totals sit alongside it. Double-click a focused card to zoom to symbols, then again for a preview of the first 100 changed lines. Select an edit to jump directly to the patch, including removed lines. Scroll or pinch to zoom continuously.

In **Source**, green + marks added lines, amber ~ marks replacements and red − counts nearby removals. Click a marker to open its diff. Replacements pair lines in patch order.

### Explore cluster

Choose **Explore cluster** for the entire connected group. The sidebar, J/K navigation and Review first follow that cluster. The PR progress bar remains global. Click an individual file to enter Focus.

- [At a distance](docs/cluster.png), stacked cards summarize groups by representative filename, file count and total line changes. Arrows retain dependency direction. A number on a line counts distinct directed file pairs. Width grows with each doubling, up to 7 px. Focus uses the number of distinct link labels between two files.
- The top stripe counts each file once by type. Hubs show the leading file type and role, or the two leading types when there are no roles. Roles overlap with types. For example, **Py 72 · Test 24** in a 72-file hub means 24 of the Python files are tests. **+N** indicates more categories. Open **Key** and hover over the hub for a full breakdown. The bottom bar shows edit volume. Green and red show additions and removals. The bar uses a logarithmic scale and fills at 1,023 edited lines. Binary files contribute to file counts only. Hover over a badge for its meaning and group count. **Key** explains the colors. ROS topic detection and file paths supply the categories.
- Drag the zoom slider in the cluster or Focus view. The label tracks the current level from Map through Names, Files, Symbols and Code.
  In clusters, zoom and pan keep moving the last rendered graph while a Web Worker computes layout and detail. Only the latest requested level waits in the queue. If the browser blocks workers, Trace computes the graph on the main thread.
- Click a stack or zoom in to [reveal its branches](docs/neighborhood.png). Zoom further for the same file cards, symbols and inline edits as Focus. **Locate file** jumps to the selection. **Fit cluster** restores the whole graph. The sidebar keeps the full cluster throughout.

- **Focus** opens a 12-file neighborhood around the selection. Zooming out stops at the full local graph. Pause briefly and scroll out again to return to the cluster, or choose **Cluster**. **Overview** returns to the whole PR.

Trace combines normalized weighted PageRank (60%, damping 0.85) and weighted degree (40%) on the undirected change graph. Structural links such as imports get weight 0.12 versus 1 for calls and topics. The strongest link per pair wins. Behavioral evidence scales the result. Changed decisions and ROS nodes are favored over pure enum modules, import-only targets and cosmetic edits. It selects up to nine hubs, rewarding distance and additional coverage. Each file belongs to its nearest hub by hop count. Earlier seeds win ties. This is a navigation aid based on inferred links. A low hub score does not imply a safe change. Review first keeps its own ordering.

[Example with 400 changed files across eight neighborhoods](docs/cluster.png)

## Function flow and ROS impact

Choose **Flow** beside Source on a C++ or Python file. The [searchable function overview](docs/flows.png) ranks edited functions by added and removed lines within their syntax ranges. Select a function or use **Next edited flow** to move between changes. Removed functions in surviving files open the patch. Matching uses signatures and then names, so renames and ambiguous overloads can appear as separate edits.

Branches, early returns, simple loops and jumps are derived on demand from the syntax tree. Click a step to open its source with the diff inline. Red lines carry base line numbers and green lines carry current line numbers. Click either marker to inspect the patch. Green, amber and red outlines indicate additions, replacements and removals. Counts show mapped lines. **Next** zooms to each changed step. Deleted lines are paired with replacements in patch order or marked “near” a surviving step. Mapping is approximate at function boundaries and for statements sharing a line. [Example flowchart](docs/flow.png)

This is an approximate statement-level view. Complex constructs such as switch, exception handlers and nested callbacks may be shown as single steps. It does not model every execution path, exception or loop update. Functions over 200 steps are excluded.

For a removed or retyped ROS message field, Trace looks for member accesses in indexed files publishing or subscribing to the matching message name. **Possible incompatible uses** opens each candidate at its source line. These are name matches, without receiver type verification. Ambiguous message names are skipped. The demo contains an example in monitor.py.

## Review first

Select **Review first** in the sidebar. J/K follow the displayed order. This optional heuristic queue includes every changed file. The order uses the following tiers, with more incoming files first within each tier.

1. ROS message files, decision logic, declarations and decorators
2. Detected state, call or output edits
3. Other edits, including unsupported or unparsed files
4. Matching parsed syntax after excluding comments

For modified C++ and Python files, Trace compares fingerprints of syntax structure and leaf tokens in both committed versions. Parse errors do not qualify for the last tier. A matching fingerprint cannot prove equivalent behavior. For example, comments may carry tooling directives and whitespace can affect macros. Configuration, generated code, renames and tests can be consequential. Trace does not mark them reviewed automatically. Hunk labels with a question mark are separate, lightweight text matches and may match comments or literals.

Reach counts distinct linked files in the head graph. ROS messages count publishers and subscribers. Other files count incoming edges. Edges can represent imports, inferred calls, dependencies or file pairings. Their presence does not establish runtime reachability. Check Connections for labels such as header, header name, imports, test import, test name and type stub. These come from static include/import extraction and path conventions. Compiler-backed resolution and dynamic imports are not yet supported.

## Navigation

The default graph starts from one changed file. It searches up to four hops in either direction and keeps one shortest path to each reachable change within a 12-file budget. Dashed cards show unchanged context, including shared callers or dependencies. Edges retain their direction. A path need not represent a runtime call chain. Unrelated changes remain in the sidebar.

- Match a card to its row by filename and number. Hover either to highlight the other. Numbers identify files within this review. A file icon means the file is outside the current graph. Selecting a visible file keeps the layout stable. Select a different file outside the graph to explore its neighborhood.
- **Context** includes nearby unchanged files. The nearby count includes direct neighbors outside the view. **Connections** lists all inferred links for the selected file even when the graph is full. Review unchanged consumers here when changing interfaces.
- Parallel arrows in the same direction share a label. On busy graphs, hover a card to see its edge labels. **Fit graph** shows the whole current neighborhood.

- Drag to pan, scroll to zoom, or use the canvas controls. The hop selector changes neighborhood depth. Zoom past 117% to see symbols and 155% for inline edits.
- Ctrl/Cmd+K searches indexed symbols and all tracked paths. J/K step through changes, R toggles review, F centers the graph on the selected file and ? shows shortcuts.
- Connections lists adjacent files and local calls. Click a local call site or definition to inspect the corresponding line. Source displays the head file, or the base for a deletion.

## Current boundaries

Rust and Tree-sitter index Python, C++ and common header files. React, TypeScript, React Flow and Dagre handle graph navigation. A windowed source viewer highlights visible lines. Focus shows a bounded neighborhood of up to 12 files. The cluster map includes all members. Use search and Connections to reach others. Source and patches load on selection or close zoom. Initial indexing is synchronous and repeated on startup. Files above 2 MB skip syntax analysis. Very large individual files still load into memory.

Nodes represent files, labeled with the first class where available. Edges are inferred in the head revision by unique short names and literal ROS 2 publisher/subscription topics. A message node groups uses of a matching type across topics. Check topic labels before assuming a runtime path. Dynamic topics, aliases, overloaded functions, remappings and similarly named symbols can produce missing or incorrect links. Signature comparisons match by name within a file. Message field comparisons track names and types. Use the patch for order, constants, defaults and other details. Trace does not yet verify receiver types, resolve full types or perform runtime analysis.

After frontend edits rerun npm run build followed by cargo build. The parser tests run with cargo test after the frontend build.

Run the graph selection tests with `node --experimental-strip-types --test tests/*.mjs` on Node 22.6 or later.

## Navigate and resume a review

Use Alt + Left or Right for review history. Drag a pane divider or focus it and use the arrow keys. Double-click to reset. Diff shows hunk navigation when there are multiple hunks. Star a file to bookmark it. Next (N) marks the current file reviewed and advances through unreviewed changes in the active order.

Architecture compares inferred calls, ROS topics and file associations. Click either endpoint to inspect it. Possible unchanged consumers include static matches from the previous revision. These are review hints and depend on parser coverage.

Save a checkpoint before reviewing an agent's next revision. Open the new range on the same browser origin with the same base commit. Checkpoint lists updated, new and reverted paths and lets you carry forward review marks when Git blob and mode match. Storage is browser-local and one checkpoint is shared per repository name and base.

## From groups to stacked PRs

Open Groups and export the suggested stack. All changed files are included, even hidden tests. Each submodule pin is atomic. Review the JSON and adjust layer order, titles and membership as needed. Grouping and dependency order are heuristic. Cycles, file moves and shared declarations may require merging layers. Keep the evidence records together with their paths.

Run the helper from the reviewed checkout with Python 3.10+ and Git. The default prints drafts without creating branches.

```sh
python3 /path/to/trace_stack.py trace-stack.json
python3 /path/to/trace_stack.py trace-stack.json --create review
```

The second command creates review-01, review-02 and so on from the exact base commit with one cumulative commit per layer. It uses a temporary index and verifies exact path coverage and final tree equality before creating refs in one transaction. Run tests on intermediate layers separately.

For GitHub, use a fresh prefix and an authenticated gh CLI configured for the same repository as origin. This example **creates branches, pushes them and opens draft PRs**, each targeting its predecessor.

```sh
python3 /path/to/trace_stack.py trace-stack.json --create proposal --publish main
```

The remote base must match the plan. Existing refs are protected. GitHub PR creation is sequential, so an API failure can leave a partially opened stack. Check existing branches and PRs before retrying.

## Optional agent-assisted drafts

The standalone helper generates path lists, line counts, change signals, ROS endpoints, inferred cross-group links and suggested checks. Preview all text before publishing. The JSON can contain private repository metadata.

For Claude or another MCP client, install the Python MCP SDK with `python3 -m pip install 'mcp>=1.12,<2'` in a virtual environment. Configure a stdio server with that environment's Python executable and two absolute arguments, `/path/to/trace_mcp.py` and `/path/to/trace-stack.json`. Use a separate export name for each stack.

Ask the agent to read stack_summary, inspect review_layer for each layer (ten file records per offset page), then call enrich_layer with a proposed title, summary, risks and verification. Ask it to distinguish suggested tests from observed runs. The server writes only a sibling trace-stack.notes.json file. It cannot publish. Apply the suggestions explicitly when previewing or creating a stack.

```sh
python3 /path/to/trace_stack.py trace-stack.json --notes trace-stack.notes.json
```

The helper checks the notes against the base, head and ordered layer paths. Git, gh and the browser work independently of MCP.

### Review questions can overlap

For an agent-assisted review, export the stack as an initial set of hints. Ask your coding agent to inspect the actual Git diff in its checkout, use stack_summary and review_layer for context, then call propose_groups once with all proposed questions. Each group has a title, a check explaining what to verify and items containing a path and optional 1-based head line. Use 0 for the diff. The same file can appear in multiple checks. No independent commit or complete partition is required.

In Groups, load the resulting trace-stack.groups.json. For example, a controller file could appear under both “Are all velocities in m/s?” and “Does the watchdog stop motion on stale data?” Each check has independent session progress. Unassigned changed files remain visible. A reference to a line does not certify coverage of the file. Switch back to Git groups to export a strict stack. Proposals never modify stack membership or file review marks.

### Detect overlaps before proposing checks

The MCP stack_summary response includes the first ten overlap hints. Call review_overlaps with the returned next_offset as offset for more. Without groups the tool looks for links across Git layers and shared ROS topics. Pass a draft groups array in the same format as propose_groups to check questions without saving. The response distinguishes shared explicit head lines, shared files and inferred context. Line 0 means the diff and never matches an exact line. Group numbers start at 1.

Ask the agent to inspect the referenced hunks, combine checks only when the intent is duplicated, and retain shared context for distinct behaviors. propose_groups returns the hints again after saving. Topic names may be remapped and exported dependency evidence is sampled, so absence of hints does not imply independence.

### Explore changes below file level

Select **Features** in the review header. Trace reads the visible changes on demand in a browser worker. Search by symbol or path, zoom into connected groups, and select any card to highlight its first added line or first removal in Diff. The graph stays open. Use Fit to see the current page.

Each changed unit appears once in a multi-hop graph. Large groups expand on zoom. Solid lines indicate a name found in an edited line, including removals. Dashed lines come from the surrounding function body. Gold marks shared targets and the count includes matches on other pages. Unlinked edits remain accessible.

These are lexical hints, not resolved call paths. Trace uses indexed Python and C++ function spans, simple field patterns including ROS messages and config keys, and fallback Git hunks. Repeated names within a scope can be combined and ambiguous destinations are skipped. The Features view is computed independently of MCP proposals and Git stack membership.

Feature cards display the enclosing class or C++ qualifier. Reference matching considers local scopes, self and this, qualified calls, simple Python import aliases, and common typed Python and C++ parameters. It falls back to unique changed names for unknown receivers. This is static inference. Overloads, nested scopes and dynamic dispatch may still be ambiguous.

### Show MCP checks on the graph

In Groups, load the matching `.groups.json` proposal and select **View on graph**. Purple cards open the question and its session checkmark. The right side opens the proposed source lines, or the file diff for whole-file references. Gold targets are shared across checks by exact file and line. Distinct lines stay independently accessible even inside one function. Hide tests removes hidden targets from the graph. Use **Inferred links** or **MCP checks** to switch views. Question completion is shared with Groups and leaves file review marks and Git branches untouched.
