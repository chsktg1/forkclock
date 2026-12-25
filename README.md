# ForkClock

ForkClock is a read-only profiler for parallel agent traces. It answers a specific question: **if one operation gets faster and nothing else changes, how much sooner does the run finish?** The bundled examples are synthetic. No agents execute, and importing a file does not send it anywhere.

**Bookmark credit:** [@cneuralnetwork's suggestion of a latency profiler for multi-agent systems](https://twitter.com/cneuralnetwork/status/2128774307383783483) is the starting idea credited in the ForkClock section of the supplied `bookmark-project-picks.md`. The fixtures, simulator and tests here implement that project brief; they are not attributed to the bookmark author.

## Run offline

Use Node.js 20.19+ on the 20.x line or 22.12+ on a newer supported line. From the directory containing the archive:

```sh
unzip forkclock.zip
cd forkclock
node server.mjs
```

Open [ForkClock on localhost](http://127.0.0.1:4173). Stop with Ctrl+C. The included production build in `dist/` needs **no package installation**, keys, external services, external fonts or internet connection. The server reads the built assets at startup, accepts GET and HEAD only, and binds IPv4 loopback on port 4173. Restart it after rebuilding. Do not open the HTML directly from disk.

For development only, install from the lockfile (requires npm registry access or a populated cache):

```sh
npm ci --no-audit --no-fund
npm run build && npm test
```

The optional `npm run dev` starts Vite on [127.0.0.1:5173](http://127.0.0.1:5173). The build runs TypeScript checking before Vite. Vitest runs once, not in watch mode. The archive includes source, the lockfile, fixtures, tests, production assets and runtime notices, not node_modules.

## A one-minute demo

1. Open **Parallel branches** and press **Replay**. Research (A) and Analysis (B) start together. Merge (M) needs both. Orange means zero slack, lavender means non-critical and the hatched extension is total slack, not another task.
2. Select the B row and click **Halve**. The operation is 3 seconds faster. The finish does not move because A still takes 8 seconds.
3. Select A. This restores B automatically. Click **Halve**. B now holds up M. The run finishes at 8 seconds, not 6. The green dashed line marks the new finish against the fixed original axis.
4. Click **Tie** to land exactly at the 6-second crossover. Both chains light up. Shorten either branch alone from a tie and the other still sets the finish. **Reset** restores the selected operation. Try dragging the slider or nudging it with the arrow keys.
5. Use the dropdown in the trace title to open **Retry with backoff** and **Tied branches**. The code button shows the normalized baseline JSON. **Import JSON** accepts a local fixture, including any of the three files in `fixtures/`. Invalid files leave the last good trace in place.

## Input contract

```json
{
  "name": "Parallel branches",
  "spans": [
    { "id": "A", "name": "Research agent", "durationMs": 8000, "dependsOn": [] },
    { "id": "B", "name": "Analysis agent", "durationMs": 6000, "dependsOn": [] },
    { "id": "M", "name": "Merge", "durationMs": 2000, "dependsOn": ["A", "B"] }
  ]
}
```

- **Required:** a nonempty spans array. Every span requires a unique string id, integer durationMs from 0 to 86,400,000 inclusive, and an explicit dependsOn array of predecessor IDs. All listed predecessors must finish before this span starts. Array order does not define execution order. Zero duration represents a milestone.
- **Optional:** trace and operation name, span kind (`work` by default or `wait`), and parentId for context only. Strings are 1 to 80 characters without leading/trailing spaces. Unknown properties are ignored. Missing predecessors, repeated edges, duplicate IDs and cycles are errors. A parent may refer to an external grouping envelope.
- **Exclusive time:** one node owns each piece of sequential work exactly once. Two different branches can legitimately overlap. Never charge an inclusive parent duration as well as the work inside it. For example, split a wrapper into setup, child operations and finalization, with explicit blocking edges. If a retry backs off for 1 second, add a 1-second wait node between attempts. The demo's retry path is 2 s of work + 1 s waiting + 4 s of work + 1 s merging, in parallel with a 5 s branch before the merge.

## Architecture and reasoning

- **Data boundary:** `shared/schema.ts` holds the types. `src/graph.ts` decodes untrusted JSON into recognized fields and verifies graph integrity before the UI accepts it. `src/samples.ts` uses the same decoder on bundled JSON. No model or extractor was called for by this project, so there is **no model substitution**. An adapter for a different trace format would supply exclusive spans to `decode` and `schedule`; it must not infer blocking edges from nesting.
- **Forward pass:** Kahn's algorithm orders nodes by explicit dependencies. A node starts at its largest predecessor finish, or zero for roots. Its finish is its start plus duration. The maximum finish across all components is the wall time. Failing to visit every node signals a cycle.
- **Reverse pass:** sinks can finish as late as the run finish. Other nodes can finish as late as the minimum of their successors' latest starts. Subtract the earliest finish from the latest finish for total slack. This includes downstream flexibility, not just the immediate idle gap. A critical node has zero slack; a critical edge also requires the predecessor finish to equal the successor start.
- **Ties:** accumulate counts of equally long incoming paths using BigInt and sum over critical sinks. An implicit common finish handles disconnected components without inventing durations. Each edit rebuilds the whole schedule in O(V + E) graph operations and space, ignoring the bit cost of large counts. The UI bounds path previews to two chains, using a count for longer summaries. Every critical operation is still highlighted.
- **Interaction:** `src/App.tsx` keeps the baseline immutable, applies one replacement duration, and calculates maximum possible savings by scheduling once with that operation set to zero. The difference between its original duration and maximum savings gives the tie point when it lies strictly inside the slider. `src/Waterfall.tsx` plots the resulting rows in SVG. Replay is a visual sweep, not a second scheduling algorithm.
- **Local execution:** `server.mjs` serves only built assets using Node built-ins. React reads a selected file in memory; there is no upload endpoint, telemetry, persisted edit, remote API or credential configuration. Runtime package and font license texts are in `notices/`.

## Verification results

Sandbox: Node.js v20.20.2, npm 10.8.2, Vite 7.3.8, Vitest 4.0.18. After `npm ci --no-audit --no-fund`, the exact command `npm run build && npm test` was run twice consecutively on the final implementation. Times below are Vite's reported bundling time and Vitest's reported suite duration, not end-to-end shell timings.

| Run | Type check | Vite build | Test files | Tests | Vitest duration |
| --- | --- | --- | --- | --- | --- |
| 1 | Passed | 1,576 modules, 1.95 s | 3/3 | 21 passed, 0 failed | 1.96 s |
| 2 | Passed | 1,576 modules, 1.78 s | 3/3 | 21 passed, 0 failed | 2.02 s |

An earlier development run had five failing assertions: four read the percentage badge as part of the seconds value, and one assumed a particular order for equally long paths. The corrected checks isolate the seconds, verify the 20% badge separately and compare the unordered chains. The generated-graph oracle passed in that earlier run as well.

| Scenario | A | B | Merge | Wall time | Saved vs. original | Critical chains |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Original | 8 s | 6 s | 2 s | 10 s | 0 s | A → M |
| Halve B only | 8 s | 3 s | 2 s | 10 s | 0 s | A → M |
| Halve A only | 4 s | 6 s | 2 s | 8 s | 2 s (20%) | B → M |
| Set A to 6 s | 6 s | 6 s | 2 s | 8 s | 2 s (20%) | A → M and B → M |

The table compares all edits to the original parallel fixture. The separate tied fixture starts at 8 seconds, so its own initial savings are zero.

- **16 graph tests** in `tests/graph.test.ts`: proof timings, slack, critical edges, parent metadata, explicit retry wait, disconnected components, milestones, invalid input, immutability and a 120-node example with 2^60 tied paths.
- **1 oracle test** in `tests/oracle.test.ts`: 512 deterministic DAGs with 1 to 8 nodes, seed 0xF04C. Each baseline and one altered duration give **1,024 schedule comparisons per run**. The independent reference enumerates every root-to-sink path for each chosen graph, compares the maximum cost and number of maximizing paths, and derives every node's slack as the total minus the longest path through that node. It also compares critical membership and the set of critical incoming edges. This is exhaustive over paths within each sampled graph, not over all possible graphs.
- **4 UI tests** in `tests/ui.test.tsx`: render the React app in jsdom, assert SVG widths and positions, both halving outcomes, tie highlights at 6,000 ms and either side at 5,999 and 6,001 ms, switching traces, reset, wait edits, and import error recovery.
- **Separate browser smoke check:** ran `node server.mjs` and used Chromium via Playwright at 1360, 820 and 375 px widths. Checked both branch edits, tie, reset, replay/pause/resume, retry and tied samples, guide and JSON dialogs, a cyclic import followed by a valid local fixture, and a 1 ms keyboard edit. No page or console errors and no non-loopback requests were observed in that production session. This check is separate from the 21 Vitest tests.

## Limits

This is read-only analysis, not a runtime, event recorder or model predictor. Dependencies stay fixed and parallel capacity is unlimited. It cannot predict different model answers, queue contention, resource scheduling, cache changes or a different retry path. Waits are fixed inputs, not inferred from gaps. The tool cannot detect double-counted inclusive durations or omitted dependencies from numbers alone.

Imports are limited to 1 MiB and 128 nodes. Only the latest imported trace is retained until reload. The slider only shortens one original duration at a time, in integer milliseconds; Halve rounds half milliseconds up. Replay compresses traces longer than 12 seconds. On narrow screens connectors are hidden; row colors, the critical-path summary and the selected operation's predecessor list remain available.

## Interview talking points

- **Why not sum spans?** The parallel fixture has 16 seconds of work but completes in 10. Only the slowest required predecessor controls when the join starts.
- **Why does a 4-second cut save 2 seconds?** A can give up its 2-second lead over B. After that, B determines the merge start. At the tie, optimizing a single branch further has no benefit, but shortening the shared merge still helps both paths.
- **Why separate nesting and blocking?** A trace hierarchy tells you which component owns work, not which completion gates another operation. Incorrect edges create false bottlenecks.
- **How do you trust the optimization?** Recompute the full graph instead of adjusting one stored path. Use an intentionally slower, independent enumeration oracle on small graphs to catch missed ties, stale slack and incorrect critical edges.
