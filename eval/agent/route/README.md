# Does the smaller model make each success cheaper?

[Explore cost and accuracy](https://dattadhebe.github.io/agent-prompt-engineer/agents/#route) · [Study plan](plan.json) · [Public results](results.json)

**Claude Code on Qwen3 4B Instruct passed the first same-model comparison.** Shortening the agent role lowered estimated cost per correct answer by 41.8% to 54.2% across the four workloads with discounted cache reads. Both setups passed 36/72 attempts. Code repair remained weak. Just one of six functions passed, three times. The [independent follow-up](../confirm/README.md) lost three writing passes, so the launcher retains the standard role.

**Codex did not qualify.** A compact role and stable home path helped extraction and classification. Code repairs had zero successes in both setups. Writing lost one pass. Both clients retain their original behavior.

## Same 4B model, shorter role

There were 432 task attempts, 18 measured warmups and no interrupted calls across three setups. This table compares the two 4B setups. Each cell in the repeats column shows the number of first passes out of six with standard → compact instructions. Costs are **estimates per correct answer** with discounted reads. The last column charges all input at the fresh rate.

| Client and workload | Three repeats | Passes / 18 | Cost per success | Savings | Full price savings |
| --- | --- | --- | --- | ---: | ---: |
| Claude Code · code | 1→1, 1→1, 1→1 | 3→3 | $0.010435 → $0.006077 | 41.8% | 46.0% |
| Claude Code · extraction | 4→4, 4→4, 4→4 | 12→12 | $0.002696 → $0.001370 | 49.2% | 48.7% |
| Claude Code · classification | 5→5, 5→5, 5→5 | 15→15 | $0.002073 → $0.000949 | 54.2% | 53.6% |
| Claude Code · writing | 2→2, 2→2, 2→2 | 6→6 | $0.005397 → $0.002699 | 49.98% | 49.5% |
| Codex · code | 0→0, 0→0, 0→0 | 0→0 | Undefined | Undefined | Undefined |
| Codex · extraction | 2→4, 2→3, 2→4 | 6→11 | $0.006857 → $0.000682 | 90.0% | 79.8% |
| Codex · classification | 4→5, 5→5, 4→4 | 13→14 | $0.003063 → $0.000397 | 87.0% | 67.0% |
| Codex · writing | 2→2, 2→2, 3→2 | 7→6 | $0.005873 → $0.001323 | 77.5% | 56.3% |

In Claude Code, the same repairs, extractions and labels passed in both setups. The writing counts stayed level but the shorter role lost one previously correct response and gained another. In Codex the changes gained five extractions and one classification. The writing comparison was inconclusive across repeats and failed the accuracy check.

## Switching from 7B to 4B with standard instructions

Changing models alone did not meet the 30% goal at equal token rates in any workload across all repeats. These are **hypothetical price ceilings** for 4B as a percentage of the 7B rates, rounded down to one decimal place. The first number is for 30% savings, the second for 50%. The [interactive view](https://dattadhebe.github.io/agent-prompt-engineer/agents/#route) lets you try different rates under “Switch models”.

| Client and workload | 7B → 4B passes / 18 | Discounted reads · 30% / 50% | Full price · 30% / 50% |
| --- | --- | --- | --- |
| Codex · code | 0→0 | Undefined | Undefined |
| Codex · extraction | 13→6 | Accuracy fell | Accuracy fell |
| Codex · classification | 9→13 | 84.7% / 60.5% | 89.8% / 64.1% |
| Codex · writing | 2→7 | Undefined | Undefined |
| Claude Code · code | 0→3 | Undefined | Undefined |
| Claude Code · extraction | 10→12 | 70.3% / 50.2% | 70.3% / 50.2% |
| Claude Code · classification | 13→15 | 67.4% / 48.2% | 67.5% / 48.2% |
| Claude Code · writing | 3→6 | Undefined | Undefined |

For example, with Claude Code and discounted reads, paying half as much per token for 4B would clear the 50% savings threshold on extraction and the 30% threshold on classification. Both writing comparisons lack a usable 7B cost in the first repeat. Codex extraction lost seven passes. This was a comparison of fixed setups. We never automatically routed a user request to another model.

## Where the tokens and errors went

These counts cover 72 actual tasks per row, excluding the separately charged warmups. No tool charges, cache writes or retries were observed.

| Client | Setup | Fresh input | Cache reads | Output | Raw → delivered passes |
| --- | --- | ---: | ---: | ---: | ---: |
| Claude Code | Original | 108,130 | 10,772 | 2,786 | 17→26 |
| Claude Code | Small | 109,672 | 9,374 | 3,991 | 36→36 |
| Claude Code | Compact | 51,658 | 4,100 | 3,197 | 36→36 |
| Codex | Original | 118,299 | 263,881 | 4,208 | 20→24 |
| Codex | Small | 124,939 | 263,886 | 9,636 | 26→26 |
| Codex | Compact | 6,711 | 131,904 | 2,550 | 31→31 |

The [local error analysis](diagnose.mjs) found that all six failed Claude Code extractions per 4B setup were valid objects with wrong contents. All seven Codex compact extraction failures also returned wrong objects. Removing Markdown cannot fix those answers. Of the 18 failed Codex repairs with standard 4B instructions, two contained a single fenced solution that passed when tested alone. The original submissions included other material and remain failures.

Three blinded AI reviewers agreed on all four criteria for 93 of 94 distinct writing answers. One criterion required a majority decision. Reviewers can share biases. The answers and review forms stay local.

## How to reproduce the comparison

The [frozen study](https://github.com/DattaDhebe/agent-prompt-engineer/commit/4cff88265ff4f19a983836c4cdb6bd426779bc42) defines the tasks, three setups, scoring script and decision before collection. The [original model](../plan.json) and [second model](plan.json) are pinned by digest. We used Codex CLI 0.177.4, Claude Code 2.1.351 and Ollama 0.40.22. Each client names the actual local model on the request.

| Setup | Model | Agent role | Client home |
| --- | --- | --- | --- |
| Original | Qwen2.5 Coder 7B | Standard | Fresh path |
| Small | Qwen3 4B Instruct | Standard | Fresh path |
| Compact | Qwen3 4B Instruct | [Short role](../common/role.mjs) | Fresh path for Claude Code, stable path for Codex |

Every turn gets an empty client home. The [relay](client.mjs) requires the expected model, project, role and tool definitions. For Compact, it checks that restoring the original role restores the full request. Codex also reuses the same temporary path within the block, which can affect cache hits. The Codex comparison measures both changes together. Neither client can use external tools in this study. All setups include the current [automatic JSON formatting rule](../automatic/README.md).

Each repeat rotates the setup order and the task order. The three setups see identical requests in the same order within a repeat. Each block starts an isolated local server with an empty cache, default reasoning settings, one inference slot, 12,288 tokens of context, ten minutes of keepalive and one measured warmup. The project and tool definitions stay fixed. Each native client starts a new session per request. The relay and client timeouts are 300 and 330 seconds. No retries or fallback calls are part of the protocol, so eventual and first-pass accuracy are identical.

- Six [JavaScript repairs](code.json) have 65 executable checks in total. All six broken functions failed and six reference repairs passed before collection. A submitted function must pass every applicable check.
- Six [extractions and six classifications](exact.json) require one exact JSON object or a case-sensitive label. The public records distinguish raw replies from delivery after local formatting. All comparisons use the delivered answer.
- Six [writing requests](writing.json) have four criteria each. Three independent AI reviewers grade distinct answers without setup, agent, repeat or usage metadata. A majority must pass each criterion. Repeated identical answers to a request share the same votes. With six distinct cases per workload, these results describe the sample and cannot predict performance on another project.

### Costs and decision

The illustrative USD prices per million tokens are $1 for fresh input, $0.10 for cache reads, $1.25 for cache writes and $4 for output. Full pricing revalues the same calls with all input at $1. The models ran locally. Hardware, power, development and evaluator time are outside these token estimates.

For each workload, divide the spend on all attempts, including failures, by attempts and multiply by 200. Add one warmup and divide by the projected number of correct tasks. Each repeat pays its own warmup. Pooled results use the mean of the three warmups. Each workload is a separate projection. Zero successes make the cost per success undefined.

For the same-model test, at least 30% savings and no first-pass decline must hold overall and in all three repeats at both cache prices. A mixed decision across repeats is inconclusive. A role used on every request must pass all four workloads in a client. The [follow-up](../confirm/README.md) uses 32 new requests and scores them separately.

The separate model comparison uses equal rates as a reference. The [price ceiling](limits.mjs) scales **all** 4B rates, including warmup, together. For a 30% saving it takes the smallest value of `0.70 × 7B cost per success ÷ 4B cost per success` across the pooled comparison and each repeat. For 50% it uses 0.50. A first-pass decline rules out that comparison at any price. Zero passes in any comparison leave the ceiling undefined. A cheaper token price cannot demonstrate a prompt improvement.

### Verify offline

With Node.js 22 or 24, run these commands from the project root. They check study inputs, block order, votes, usage, projections and price bounds without contacting a model.

```sh
node eval/agent/route/run.mjs audit
node eval/agent/route/report.mjs verify
node --test test/route.test.mjs test/route-limits.test.mjs test/route-results.test.mjs test/route-scenario.test.mjs
```

### Collect a new sample

Use a fresh trusted checkout with Git, the pinned clients, Ollama and both local models. Set `APE_CLAUDE_BIN` if necessary. The original setup uses the normal Ollama store for `qwen2.5-coder:7b`. For [Qwen3 4B Instruct](https://ollama.com/library/qwen3:4b-instruct), point `APE_ROUTE_MODELS` at the [Ollama model directory](https://docs.ollama.com/faq#how-do-i-set-the-location-of-my-models) containing that tag. If both are already installed together, that can be the same directory. The default secondary directory is `.agent-local/route-models-q3/`. The collector checks the pinned digests and does not download weights.

```sh
node eval/agent/route/run.mjs mock
node eval/agent/route/run.mjs probe
node eval/agent/route/run.mjs collect
node eval/agent/route/report.mjs blind
```

The mock checks the client layout without inference. The probe runs six unrelated one-word questions outside the study. Preserve any interrupted block. Unmetered work disqualifies an affected comparison. Give each reviewer only their assigned `route-review-N.local.json` under `.agent-local/trials/`. Fill only the four binary `checks` digits in rubric order, using 1 for pass and 0 for fail. Then run `node eval/agent/route/report.mjs score` for the local record and `node eval/agent/route/diagnose.mjs` for aggregate failure counts. Use the restricted code grader only on synthetic repairs. Untrusted code needs an external sandbox.

Keep the local replies, forms and logs private. The [public evidence](results.json) contains counts, grades, anonymous votes and configuration identifiers. It supports recomputing results. Independently regrading the text requires a new local run.
