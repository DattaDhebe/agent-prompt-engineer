# Claude Code follow-up on 32 new requests

**Keep the standard role.** The [first comparison](../route/README.md) passed all four workload checks. On new tasks, the shorter role still lowered estimated cost per success by at least 30% without a first-pass decline in code repair, extraction and classification. Writing lost three passes. Its estimated savings fell below 30% under both cache prices. The same instruction change applies to every task, so a regression in writing rules it out.

[Explore the follow-up](https://dattadhebe.github.io/agent-prompt-engineer/agents/#confirm) · [Frozen design](plan.json) · [Sanitized results](results.json)

## What changed

Each workload has eight new tasks. Each pair shows standard → shorter role. The repeat columns are first passes out of eight. The cost column uses discounted cache reads, and the last column prices every input token at the full rate.

| Workload | Repeat 1 | Repeat 2 | Repeat 3 | Passes / 24 | Estimated cost per success | Savings | Full price savings |
| --- | --- | --- | --- | --- | --- | ---: | ---: |
| Code repairs | 3→6 | 3→5 | 3→3 | 9→14 | $0.006190 → $0.001897 | 69.4% | 70.2% |
| Extraction | 6→6 | 6→6 | 6→6 | 18→18 | $0.002376 → $0.001192 | 49.8% | 49.3% |
| Classification | 5→6 | 5→6 | 6→6 | 16→18 | $0.002458 → $0.001007 | 59.0% | 58.5% |
| Writing | 4→3 | 3→3 | 5→3 | 12→9 | $0.003500 → $0.002519 | 28.0% | 29.6% |

Across 96 attempts per setup, first passes rose from 55 to 59. The shorter role gained six repairs and lost one, gained two labels and lost three writing passes. The same extraction attempts passed in both setups. With no retries or fallbacks, eventual success equals first-pass success.

The three writing losses came from the guest room notebook in repeat 1 and the museum script and award nomination in repeat 3. Each failed both a style or format check and a check on required facts. With discounted cache reads, writing savings varied from 10.3% to 45.9% across repeats. Only repeat 2 met both thresholds. The writing result is inconclusive across repeats, and the pooled accuracy decline alone prevents adoption.

| Setup | Fresh input | Cache reads | Output | Total tokens | Cost of the 96 attempts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standard | 145,022 | 13,810 | 8,163 | 166,995 | $0.179055 |
| Shorter | 68,549 | 5,899 | 4,833 | 79,281 | $0.088471 |

These totals cover the tasks only, including all failures. The per-success estimates above additionally charge a warmup once per 200 future requests. There were no reported cache writes, paid tools or unmetered calls. The local model issued no bill. Power, hardware, development and reviewer time are outside the projections.

## What stayed fixed

The [protocol commit](https://github.com/DattaDhebe/agent-prompt-engineer/commit/eebf83160c54edf282859102d78f7bf3f77624b9) froze the 32 independent tasks before collection. We repeated only the client and model pair that passed all four workloads in the first study. We retained Claude Code 2.1.351, local Qwen3 4B Instruct, Ollama 0.40.22, the pinned [role](../common/role.mjs), project guide, tool definitions, reasoning defaults and [pricing assumptions](../route/README.md#costs-and-decision). Each repeat starts a fresh server per setup with an empty cache and one measured warmup. The task order rotates across repeats and matches within a pair. The first setup alternates between repeats. We kept both studies separate.

- [Code repairs](code.json) require all applicable executable checks. There were 83 in total. Every original function failed and every reference solution passed before collection.
- [Extraction and classification](exact.json) require an exact JSON object or case-sensitive label. Automatic JSON formatting changed no answers.
- [Writing](writing.json) requires four criteria to pass, each by a majority of three independent blinded AI reviewers. The reviewers agreed on all four criteria for 34 of 35 distinct answers. Identical responses to the same task share votes. AI reviewers may have common biases.

The sample contains eight distinct tasks per workload. Neither study measured a system that selectively changes the role only on particular workloads. A future selective system needs its own trials, including misclassification costs and unchanged requests.

## Reproduce the checks

From the repository root with Node.js 22 or 24, recompute the evidence without calling a model.

```sh
node eval/agent/confirm/run.mjs audit
node eval/agent/confirm/report.mjs verify
node --test test/confirm.test.mjs test/agent-results.test.mjs
```

To collect fresh observations, use an empty trusted checkout and the [same local prerequisites](../route/README.md#collect-a-new-sample). Only the secondary model and Claude Code are needed for this follow-up. Set `APE_ROUTE_MODELS` to the local 4B model store and `APE_CLAUDE_BIN` to the native executable if necessary. Run `node eval/agent/confirm/run.mjs collect` followed by `node eval/agent/confirm/report.mjs blind`. Each reviewer should receive only one `confirm-review-N.local.json` from `.agent-local/trials/`. Fill only the four binary `checks` digits in rubric order, using 1 for pass and 0 for fail.

Run `node eval/agent/confirm/report.mjs score` to create the private score record. Preserve interrupted blocks and keep replies, forms and logs local. Use the restricted code grader only for synthetic tasks. Untrusted submissions require an external sandbox.
