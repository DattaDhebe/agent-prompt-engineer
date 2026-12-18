# Does a filename hint help agents read the right file?

**Keep this experiment off.** In the [workspace study](../workspace/README.md), neither client consulted the project on any non-code request. A filename hint prompted some additional lookups in four new development exercises. Only Claude Code’s extraction improved. Both clients lost the code repair they previously passed.

This was a development check on four deliberately unambiguous examples, one per workload. Each client tried each setup once. One run cannot establish a stable improvement. These cases are excluded from held-out testing.

## Method

Both setups use the existing APE coding rule. The [experimental helper](locator.mjs) receives only a small list of approved synthetic paths and the unchanged request. It looks for a single multiword filename stem in the request. For example, “tide survey” matches `notes/tide-survey.md`. There is no content read, model call or directory scan to find the path. The helper returns the original packet when it cannot resolve the match or identify the expected user-level project guidance. It never replaces the request, developer instructions, tools or tool output.

The study runner appends a cue to the project guidance in memory for the hint arm only. This asks the agent to use the local file reader. The exact path used by the reader is private. The public data can verify that a read occurred and whether the task passed. It cannot prove which file was opened. This simple phrase matcher can select a file the user has mentioned for another reason. It is confined to the controlled study and is absent from the installer.

The [four exercises](development.json) use the same tools, client versions, local model, pricing and grading as the [project study](../workspace/plan.json). Each block starts cold and reuses one local model slot. Clients start fresh on each task. Codex ran APE first and Claude Code ran the hint first. Three blinded reviewers graded each distinct writing reply on four criteria. There were 16 attempts, 31 model calls and 15 tool actions.

## Outcome

Each pair shows APE alone → APE plus a path hint. Estimated spend includes every model call and discounts cache reads. Each cell in the pass column covers one task on each side.

| Client | Task | Pass | Calls | Tokens including cached input | Estimated spend |
| --- | --- | --- | ---: | ---: | ---: |
| Codex | Repair | Yes → No | 4 → 3 | 22,744 → 16,930 | $0.009379 → $0.008090 |
| Codex | Extraction | No → No | 1 → 2 | 5,405 → 11,015 | $0.002286 → $0.003204 |
| Codex | Classification | No → No | 1 → 1 | 5,410 → 5,437 | $0.002318 → $0.002329 |
| Codex | Writing | No → No | 1 → 1 | 5,382 → 5,409 | $0.002148 → $0.002194 |
| Claude Code | Repair | Yes → No | 4 → 3 | 9,645 → 7,018 | $0.005097 → $0.004126 |
| Claude Code | Extraction | No → Yes | 1 → 3 | 2,230 → 6,824 | $0.002570 → $0.003248 |
| Claude Code | Classification | No → No | 1 → 3 | 2,200 → 6,883 | $0.002454 → $0.003460 |
| Claude Code | Writing | No → No | 1 → 1 | 2,143 → 2,171 | $0.002199 → $0.002242 |

The cheaper repair attempts both failed. With the hint, Codex saved a failing function. Claude Code never saved a change. At least one side failed in every workload comparison. Those zero-pass costs per success are undefined. There is no defensible percentage saving.

## Verify

Run these commands from the repository root with Node.js 22 or 24. They check the inputs, [anonymous counters and grades](evidence.json), matcher and failure handling offline.

```sh
node eval/agent/locator/probe.mjs audit
node eval/agent/locator/score.mjs verify
node --test test/locator.test.mjs test/locator-dev.test.mjs
```

For a new sample use a clean evaluation copy with the [workspace prerequisites](../workspace/README.md#reproduce). `node eval/agent/locator/probe.mjs collect` runs actual local inference. `node eval/agent/locator/score.mjs blind` creates three private forms under `.agent-local/trials/`. Use separate reviewers and change only each four-digit `checks` field. In a separate evaluation copy with the historical evidence moved aside, run `node eval/agent/locator/score.mjs record`. The recorder refuses to overwrite evidence. Keep the ledger and review forms private.
