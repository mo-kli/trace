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

## Review a real branch or GitHub PR

Run the binary from anywhere inside a local checkout. Use two dots for a direct comparison, three for a merge-base comparison. Without arguments Trace compares HEAD^ to HEAD. It ignores uncommitted changes. Restart to pick up new commits.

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

Press **O** or choose **Overview** to see all changed files across the repository and its submodules. Each cluster groups changed files connected by inferred links, ignoring direction. Unchanged intermediaries do not merge clusters. A separate list includes unlinked files. For groups above 32 files, the diagram becomes a sample of up to 200 status dots. The scrollable list still contains every member.

[Overview screenshot](docs/overview.png) · [Inline edits screenshot](docs/zoom.png)

Select a file to inspect its diff. Use its arrow to open the focused neighborhood. The meter shows relative edit volume on a logarithmic scale with green additions and red deletions. Exact totals sit alongside it. Double-click a focused card to zoom to symbols, then again for a preview of the first 100 changed lines. Select an edit to jump directly to the patch, including removed lines. Scroll or pinch to zoom continuously.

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

Rust and Tree-sitter index Python, C++ and common header files. React, TypeScript, React Flow and Dagre handle graph navigation. A windowed source viewer highlights visible lines. The graph shows a bounded neighborhood of up to 12 files. Use search and Connections to reach others. Source and patches load on selection or close zoom. Initial indexing is synchronous and repeated on startup. Files above 2 MB skip syntax analysis. Very large individual files still load into memory.

Nodes represent files, labeled with the first class where available. Edges are inferred in the head revision by unique short names and literal ROS 2 publisher/subscription topics. A message node groups uses of a matching type across topics. Check topic labels before assuming a runtime path. Dynamic topics, aliases, overloaded functions, remappings and similarly named symbols can produce missing or incorrect links. Signature comparisons match by name within a file. Message field comparisons track names and types. Use the patch for order, constants, defaults and other details. Trace does not yet verify field accesses, resolve full types or perform runtime analysis.

After frontend edits rerun npm run build followed by cargo build. The parser tests run with cargo test after the frontend build.

Run the graph selection tests with `node --experimental-strip-types --test tests/*.mjs` on Node 22.6 or later.
