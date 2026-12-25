<h1 align="center">
  <img src="docs/trace.svg" width="80" height="80" alt=""><br>
  Trace
</h1>

<p align="center">
  <strong>Visual code review for large pull requests</strong><br>
  Zoom from a dependency graph to a single changed line in your browser.
</p>

<p align="center">
  <a href="#quick-start">Quick&nbsp;start</a> ·
  <a href="#try-the-demo">Demo</a> ·
  <a href="docs/review.md">Guide</a> ·
  <a href="docs/stacks.md">Stacks&nbsp;&amp;&nbsp;MCP</a>
</p>

[![Trace showing a ROS message change alongside the dependency graph and Git diff](docs/review.png)](docs/review.png)

Trace runs locally and reads committed Git revisions, including pinned submodules. It indexes **Python**, **C++** and **ROS 2 messages** so you can follow a changed interface into callers the patch left untouched. Other files are available in the diff and source views.

No hosted service, coding agent or ROS installation is required.

## Quick start

Build from source with Git, Node.js 22.6+ and npm, Rust 1.88+ with Cargo, and a C/C++ toolchain. The examples use a POSIX shell. Build the frontend first so Cargo can embed it in the executable.

```sh
git clone https://github.com/mo-kli/trace.git
cd trace
npm ci
npm run build
cargo build --release --locked
trace_bin="$PWD/target/release/trace"
"$trace_bin" --browse
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). Choose a local repository, select **Base** and **Compare**, then click **Open review**. Hover over a candidate branch to preview changed files and line counts.

Stop the server with Ctrl+C. The examples below reuse `trace_bin` in the same shell. Set `TRACE_PORT` to use a different port.

### Try the demo

Can you find the consumer that still reads a removed field? From the Trace directory, run the demo with GNU sed available as `sed`. It creates a temporary repository with two commits.

```sh
demo=$(./demo.sh)
(cd "$demo" && "$trace_bin" review main...HEAD)
```

Open `interfaces/Obstacle.msg` and find the deleted `radius` field. Under **Possible incompatible uses**, follow the reference to `safety/monitor.py`. The file was unchanged, but it still reads `obstacle.radius`.

## Review a local branch

Run Trace inside the repository you want to review. It reads committed revisions and ignores uncommitted changes.

| Command | Comparison |
| --- | --- |
| `"$trace_bin"` | Latest commit against its first parent |
| `"$trace_bin" review main...HEAD` | Changes on the current branch since its common ancestor with `main` |
| `"$trace_bin" review main..HEAD` | Direct comparison of the two tips |

Submodules appear as marked folders. Trace compares their pinned commits recursively using local Git objects. An **Unavailable** folder means its contents are missing from the review totals. See [submodule setup and troubleshooting](docs/review.md#submodules).

## Review a GitHub pull request

From a local clone, fetch the target branch and PR head without switching branches. This example uses PR 184 targeting `main` on `origin`. Replace those values for your repository.

```sh
git fetch origin main
git fetch origin refs/pull/184/head
"$trace_bin" review origin/main...FETCH_HEAD
```

## Navigate a review

| Goal | Where to start |
| --- | --- |
| See the entire change | Press **O** for [Overview](docs/overview.png). Open a cluster and zoom from [groups of files](docs/cluster.png) to [inline edits](docs/zoom.png). |
| Find unchanged callers | Select a file, enable **Context** and inspect **Connections**. Search paths and symbols with **Ctrl/⌘ + K**. |
| Inspect a decision | Open **Flow** on a Python or C++ file. Select an edited function, then click a [flowchart step](docs/flow.png) to see its source and diff. |
| Review in batches | Use **Groups** for related files or **Review first** for a suggested order. **N** marks a file reviewed and advances. |
| Revisit a revised PR | Save a **Checkpoint** before opening the new revision. Trace can carry forward review marks for unchanged files. |

See the [review guide](docs/review.md) for graph controls, shortcuts, Features and analysis limits. The [stack and MCP guide](docs/stacks.md) covers exporting groups, creating stacked draft PRs and adding agent-assisted review questions.

## Limits and privacy

- **Static analysis can miss links or suggest incorrect ones.** Verify inferred calls, message consumers and control flow against the source, particularly with dynamic dispatch, overloads or ROS remapping.
- **Large files and renames** have limited analysis. Trace skips syntax indexing above 2 MB and shows renames as a deletion and an addition.
- **Use trusted local repositories.** The server binds to loopback and lets local clients browse folders and read repository contents. Keep the port private. Review progress and checkpoints are stored in the browser.

## Development

After frontend changes, rebuild the UI before compiling Rust. Run the tests from the Trace directory.

```sh
npm run build
cargo test --locked
node --experimental-strip-types --test tests/*.mjs
```

For local Git integration checks, run `cargo build --locked` followed by `python3 tests/picker.py` and `python3 tests/submodules.py`.
