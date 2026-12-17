# When should an agent shorten its instructions?

[Try the café ticket](https://dattadhebe.github.io/agent-prompt-engineer/agents/#dispatch) · [Frozen design](https://github.com/DattaDhebe/agent-prompt-engineer/commit/b836d2ffc2bc03ce34991dd9648084f3e4b1ca27) · [Per-attempt results](results.json)

**Keep the standard role.** The selector changed just four of 32 requests. Claude Code passed 41/96 attempts in each setup. Estimated cost per success fell **4.8%** overall at discounted cache prices and **5.7%** at full prices. Writing lost a pass. Two Codex interruptions left total cost unknown. Neither client met the [30% goal](../../../GOAL.md).

## Claude Code

Each row covers eight distinct tasks repeated three times per setup. Arrows go from the standard setup to automatic selection. The last two columns give the **change in estimated cost per correct answer**, including failures and setup. Negative values mean a lower cost.

| Workload | Passes in each round / 8 | Total / 24 | USD per success, discounted reads | Change | Full price change |
| --- | --- | --- | --- | ---: | ---: |
| Repair | 1→2, 3→1, 2→1 | 6→4 | $0.007759 → $0.011552 | +48.9% | +49.0% |
| Extraction | 4→5, 4→5, 4→5 | 12→15 | $0.003616 → $0.002720 | −24.8% | −24.7% |
| Classification | 3→3, 3→3, 3→3 | 9→9 | $0.004543 → $0.004288 | −5.6% | −5.6% |
| Writing | 4→5, 5→4, 5→4 | 14→13 | $0.002680 → $0.002661 | −0.7% | −4.6% |

**All three extra extraction passes came from one café ticket.** On the [request for the second drink](exact.json), the standard role passed 0/3 and the shorter role passed 3/3. The selected classification passed 3/3 both ways. The two selected writing tasks fell from 1/6 to 0/6. The selector changed no repair instructions. Repeated generation and cache history can affect unchanged tasks too.

## Codex

Only round one had complete observations in both setups. These figures describe that round alone. No full-study savings estimate is possible.

| Workload | First passes / 8 | Passes on selected requests | USD per success, discounted reads |
| --- | --- | --- | --- |
| Repair | 0→0 | None selected | Undefined in both |
| Extraction | 5→6 | 1→1 of 1 | $0.003866 → $0.003106 |
| Classification | 3→3 | 1→1 of 1 | $0.005952 → $0.005587 |
| Writing | 5→3 | 1→0 of 2 | $0.003777 → $0.005578 |

In round two the candidate client exited with status 1 on request nine (`dispatch-extraction-04`). In round three the standard client exited with status 1 on request 19 (`dispatch-code-07`). Neither request was selected. The cause is unknown. The [recovery script](remaining.mjs) continued only with independent scheduled blocks after the first exit. It never retried an attempt or reconstructed the interrupted cache.

## What was counted

Of 384 planned task attempts, **346 returned a metered reply, two failed with unknown usage and 36 never started**. The 12 metered warmups are separate. The table includes every observed reply, including unpaired and partial rounds. Each failure with missing usage counts as an unsuccessful attempt. The Codex rows cover different tasks and cannot be compared directly.

| Client and setup | Passed / attempted | Fresh input | Cache reads | Output | Known task cost | Three warmups |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex standard | 33/83 | 143,265 | 300,537 | 14,087 | $0.2296667 + unknown | $0.015996 |
| Codex by task | 26/73 | 120,287 | 241,910 | 8,679 | $0.1791940 + unknown | $0.016000 |
| Claude Code standard | 41/96 | 146,077 | 13,841 | 5,033 | $0.1675931 | $0.004761 |
| Claude Code by task | 41/96 | 138,472 | 11,369 | 4,957 | $0.1594369 | $0.004761 |

These are estimates for local runs. We valued a million fresh input tokens at $1, cache reads at $0.10, cache writes at $1.25 and output at $4. Full pricing charges all input at $1. No metered call had cache writes, tool charges, fallback calls or retries. First-pass and eventual success coincide. Hardware, electricity and evaluation time are outside the estimate.

For each complete comparison, add one mean warmup per 200 requests to the average task cost, then divide by the fraction that passed. Use the actual warmup for a single round. For Claude Code across all workloads this gives $0.004106 → $0.003907 per success with discounted reads. A pooled figure can hide a workload regression.

## How selection worked

We tested [fixed rules](../../../profiles/dispatch.mjs) on 505 development examples. The first version made two errors on the last 112, confusing an extraction with a calculation and accepting undefined label choices. The revised rule recognized 82/215 eligible requests in development. On a [separate language screen](../../../test/fixtures/dispatch-holdout.json), it recognized 17/64 eligible requests and left all 64 controls unchanged. The [later comparison](../general/README.md) exposed two unsafe writing selections on a different panel.

The [plan](plan.json) fixed the requests and scoring before collection. Both setups used read-only Codex CLI 0.177.4 and Claude Code 2.1.351 with local Qwen3 4B Instruct on Ollama 0.40.22. We matched model digest, project instructions, reasoning settings, tools, task order and initial cache state within a pair. Each block started a fresh server with one slot and a 12,288-token context. Each task used a fresh client session and the same automatic JSON delivery rule. That rule changed no answers in this sample.

Only a selected request used the [shorter role](../common/role.mjs) and a [fixed reminder](../../../profiles/dispatch-role.mjs) after the reusable context. Selected Codex sessions also used the same path for a fresh empty home. This tests both changes together. The agent received the original request and project rules. A local mock checked both native clients with all four task types and one ambiguous request before collection.

- [86 repair replies](code.json) faced executable JavaScript tests.
- [173 extraction and classification replies](exact.json) required an exact object or case-sensitive label.
- [87 writing replies](writing.json) produced 63 distinct request-answer pairs. Three blinded AI reviewers agreed on all four criteria for 61 of those pairs. Each criterion needed a majority, and all four had to pass. Reviewers can share biases.

A workload needed correct activation, at least 30% savings per success at both prices, and no first-pass decline overall or on selected requests. The checks apply to the pooled result and each round. All four workloads must pass for a client, followed by independent confirmation.

## Verify offline

From the repository root with Node.js 22 or 24, run the following without agents, credentials or models.

```sh
node eval/agent/dispatch/run.mjs audit
node eval/agent/dispatch/interrupted.mjs verify
node --test test/dispatch*.test.mjs test/general.test.mjs
```

The [interruption report](interrupted.mjs) checks both exact stopping points, validates every recorded row and uses the frozen comparison on complete pairs. The two failed calls retain null usage. It rejects additional text fields and missing rows. Private replies and reviewer forms stay local.

For a fresh run, use a clean trusted checkout with the [pinned clients and 4B model](../route/README.md#collect-a-new-sample). Set `APE_ROUTE_MODELS` to the 4B model store and `APE_CLAUDE_BIN` to the native executable if needed. The 7B model is unnecessary here.

```sh
node eval/agent/dispatch/run.mjs mock
node eval/agent/dispatch/run.mjs collect
node eval/agent/dispatch/report.mjs blind
```

After a complete run, give each reviewer only one `dispatch-review-N.local.json` under `.agent-local/trials/`. Fill only the four `checks` digits in rubric order, using 1 for pass and 0 for fail. Run `node eval/agent/dispatch/report.mjs score` for the private record. Use the restricted grader only for synthetic repairs. Untrusted code needs an external sandbox.

Preserve interruptions. The `blind` and `score` actions of `interrupted.mjs` apply only to the two boundaries recorded here. Do not substitute a different failed run or restart a partial block.
