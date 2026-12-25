# Review groups, stacked PRs and MCP

[Back to Trace](../README.md) · [Review guide](review.md)

Use **Groups** to review related files together. The default groups are limited by the commit count and capped at eight. Choose **Detailed** for smaller groups.

A **stack** assigns every changed path to one layer. An optional **review question** can cover part of a file and overlap other questions. You can use either workflow independently. Treat exported plans and notes as private repository data when sharing them with an agent.

## Preview a stack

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

Ask the agent to read stack_summary, inspect review_layer for each layer (ten file records per offset page), then call enrich_layer with a proposed title, summary, risks and verification. Ask it to distinguish suggested tests from observed runs. The server saves draft text to a sibling `trace-stack.notes.json` file and review questions to `trace-stack.groups.json`. It cannot publish. Apply the suggestions explicitly when previewing or creating a stack.

```sh
python3 /path/to/trace_stack.py trace-stack.json --notes trace-stack.notes.json
```

The helper checks the notes against the base, head and ordered layer paths. Git, `gh` and the browser work independently of MCP.

### Review questions can overlap

For an agent-assisted review, export the stack as an initial set of hints. Ask your coding agent to inspect the actual Git diff in its checkout, use stack_summary and review_layer for context, then call propose_groups once with all proposed questions. Each group has a title, a check explaining what to verify and items containing a path and optional 1-based head line. Use 0 for the diff. The same file can appear in multiple checks. No independent commit or complete partition is required.

In Groups, load the resulting trace-stack.groups.json. For example, a controller file could appear under both “Are all velocities in m/s?” and “Does the watchdog stop motion on stale data?” Each check has independent session progress. Unassigned changed files remain visible. A reference to a line does not certify coverage of the file. Switch back to Git groups to export a strict stack. Proposals never modify stack membership or file review marks.

### Detect overlaps before proposing checks

The MCP stack_summary response includes the first ten overlap hints. Call review_overlaps with the returned next_offset as offset for more. Without groups the tool looks for links across Git layers and shared ROS topics. Pass a draft groups array in the same format as propose_groups to check questions without saving. The response distinguishes shared explicit head lines, shared files and inferred context. Line 0 means the diff and never matches an exact line. Group numbers start at 1.

Ask the agent to inspect the referenced hunks, combine checks only when the intent is duplicated, and retain shared context for distinct behaviors. propose_groups returns the hints again after saving. Topic names may be remapped and exported dependency evidence is sampled, so absence of hints does not imply independence.

### Show MCP checks on the graph

In Groups, load the matching `.groups.json` proposal and select **View on graph**. Purple cards open the question and its session checkmark. The right side opens the proposed source lines, or the file diff for whole-file references. Gold targets are shared across checks by exact file and line. Distinct lines stay independently accessible even inside one function. Hide tests removes hidden targets from the graph. Use **Inferred links** or **MCP checks** to switch views. Question completion is shared with Groups and leaves file review marks and Git branches untouched.
