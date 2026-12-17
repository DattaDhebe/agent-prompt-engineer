# Can a single shorter role reduce the cost of correct answers?

[Compare both clients and try your prices](https://dattadhebe.github.io/agent-prompt-engineer/agents/#common) · [Frozen design](plan.json) · [288 attempts, 12 warmups and review votes](results.json)

**Keep the standard instructions in both clients.** The shared role used fewer tokens in all three rounds. Both clients lost correct classifications in round two. Claude Code also fell from seven to six correct extractions overall. The role applies to every request, so a gain in code repair alone cannot qualify it.

## Correct tasks and cost per success

Each pair shows original → shared role. Six requests per workload ran three times. Each task had one attempt, so the first and eventual pass counts are identical. The cost column uses discounted reads. The next columns show the change in estimated cost per success at each price. Gains and losses count paired attempts that changed from incorrect to correct or vice versa.

| Client and workload | First passes by round | Out of 18 | Estimated cost per success | Discounted reads | Full price | Gained / lost | Checks |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Codex code repairs | 2→3, 1→2, 2→2 | 5→7 | $0.009700 → $0.005413 | -44.2% | -72.9% | 3 / 1 | Inconclusive |
| Codex extraction | 3→2, 2→4, 3→3 | 8→9 | $0.004922 → $0.003641 | -26.0% | -67.7% | 2 / 1 | Inconclusive |
| Codex classification | 2→2, 3→1, 1→3 | 6→6 | $0.006367 → $0.005179 | -18.7% | -65.0% | 3 / 3 | Inconclusive |
| Codex writing | 1→0, 0→1, 0→0 | 1→1 | $0.047050 → $0.038125 | -19.0% | -61.3% | 1 / 1 | Inconclusive |
| Claude Code code repairs | 3→3, 2→3, 1→2 | 6→8 | $0.006411 → $0.002744 | -57.2% | -56.9% | 3 / 1 | Passed here |
| Claude Code extraction | 2→2, 3→2, 2→2 | 7→6 | $0.004626 → $0.002745 | -40.7% | -40.1% | 0 / 1 | Inconclusive |
| Claude Code classification | 2→3, 3→2, 2→2 | 7→7 | $0.004248 → $0.001971 | -53.6% | -53.0% | 4 / 4 | Inconclusive |
| Claude Code writing | 1→2, 3→0, 1→0 | 5→2 | $0.008079 → $0.010694 | +32.4% | +33.4% | 1 / 4 | Inconclusive |

Only **Claude Code repairs** met the accuracy and cost requirements at both prices across all rounds. Even there, 10 of 18 answers failed. Codex repairs gained two passes overall, but the third round saved only 23.8% at the discounted price. Both clients ended up with the same number of correct classifications as before despite losses in round two.

Writing fell from 5 to 2 passes in Claude Code. Two shared-role rounds had zero correct answers. In Codex, at least one setup had zero writing passes in every round. Cost per success is undefined in those cases, even when the combined estimate looks favorable. “Inconclusive” also covers cases where a round and the combined result disagree on meeting the target.

## What the model processed

Each setup handled 72 tasks per client. Trial spending covers every measured task. The last column lists the total for all three warmups separately. No calls were interrupted. There were no cache writes, tool charges or retries.

| Client and setup | Fresh input | Cache reads | Output | Trial tokens | Estimated trial spend | Full price | Three warmups |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex original | 119,694 | 263,888 | 6,288 | 389,870 | $0.171235 | $0.408734 | $0.015726 |
| Codex shared role | 119,685 | 13,612 | 4,544 | 137,841 | $0.139222 | $0.151473 | $0.005294 |
| Claude Code original | 118,754 | 1,540 | 5,375 | 125,669 | $0.140408 | $0.141794 | $0.004763 |
| Claude Code shared role | 55,394 | 1,540 | 4,451 | 61,385 | $0.073352 | $0.074738 | $0.002115 |

Codex processed 64.6% fewer trial tokens. Fresh input barely changed, so the discounted estimate fell only 18.7%. Claude Code processed 51.2% fewer tokens, mostly fresh input, cutting the estimate by 47.8%.

The [price calculator](https://dattadhebe.github.io/agent-prompt-engineer/agents/#common) keeps the observed answers and token counts fixed. Open **Try your own token prices** and enter fresh input, read and output rates per million tokens. The calculator reprices every warmup and task separately and checks first passes and cost per success in each round. A price change cannot reverse an accuracy loss. Accuracy on other models remains untested.

## What went wrong?

A [post-study check](diagnose.mjs) examined incorrect replies without changing any grades. With the shared role, Codex picked a valid but wrong label in 10 of its 12 classification errors. Claude Code did so in nine of 11. A formatting check that merely accepts a listed answer would miss all 19. Six of the nine failed Codex extractions and three of the 12 failed Claude Code extractions were already parseable objects with incorrect content. None of the 21 failed shared-role repairs contained a single matching fenced block surrounded by extra text. Removing commentary around one such block could recover only one original Codex repair.

The JSON formatter removed 24 outer fences in total. Seven of those replies still failed. The three reviewers agreed unanimously on 274 of 280 writing criteria, including all four criteria on 64 of 70 distinct answers.

## What changed for the model?

The [earlier study](../brief/README.md) chose different roles based on the request. It sometimes picked a role for the wrong reason. The [follow-up](../solo/README.md) found that a stricter rule also rejected most eligible repairs. In this comparison the **same short role** applies to all four workloads, including the warmup. The user never supplies a task label. We preserve the request exactly and ask the model to infer what to do.

The [experimental relay](transport.mjs) runs between an isolated native CLI and local Ollama. It checks the complete stock role against a pinned digest, then substitutes the [short role](role.mjs) in a copy of the request. The baseline keeps the original. Before sending a request we restore just that field in a second copy and compare the entire packet with the original. The project guide, permissions, tool definitions, reasoning settings, attribution, Git status reminder when present, and user message stay intact. The standard Codex adapter renders all three developer sections for Qwen on both sides. An unexpected role or changed guide leaves the packet unchanged and invalidates the experiment.

We tested the native request layout in 20 fresh sessions against a mock that rejects inference, including a request that depends on a missing build log. We also checked that changing the role, input, guide, model or tools prevents substitution. This confirms request handling. It cannot tell us whether a model will ask the right clarifying question. The experiment runs only on synthetic inputs in an empty Git project. It does not authorize changing real project instructions, tool-enabled editing sessions or hosted clients.

## How we compared costs and accuracy

We [committed the plan](https://github.com/DattaDhebe/agent-prompt-engineer/commit/2cb960839b51d077d650811afebe64d9e32c071c) with the cases, grading rules, collector and role before collecting answers. Independent authors prepared the tasks without seeing the candidate role. Each client used the same version on both sides, Codex CLI 0.177.4 or Claude Code 2.1.351. The model was local `qwen2.5-coder:7b` on Ollama 0.40.22 with the [pinned digest and reasoning defaults](../plan.json).

Each repeat uses 24 distinct requests in a rotated order shared across setups and clients. We reverse the order of clients and setups in the second repeat. Each setup and repeat starts with an empty model cache and one measured warmup. We use a fresh temporary client home for each request, one inference lane, a 12,288-token context and a ten-minute keepalive. Both setups have a 300-second relay timeout and a 330-second CLI timeout. We increased both limits for this new study after the earlier timeout. No answer reuse, paid tools, supplementary prompts or retries.

- [Code repairs](code.json) must pass every applicable executable check. There are 60 checks across six JavaScript functions. All six original functions failed and all six reference repairs passed before collection.
- [Extraction and classification](exact.json) require an exact JSON object or one exact label after trimming surrounding whitespace. Both setups use the same [automatic JSON delivery rule](../automatic/README.md).
- [Writing](writing.json) must satisfy all four criteria by majority vote. Three independent AI reviewers each scored the distinct responses in a shuffled order with no information about client, cost, setup or repeat. Repeated answers to the same task share one review. Subjective grading and the small sample limit generalization.

Local Ollama issued no bill. The illustrative prices per million tokens are $1 for fresh input, $0.10 for cached input, $1.25 for cache writes and $4 for output. The second view prices all input at $1. Each workload projects 200 tasks. We scale its total spending, including failed attempts, to that volume, add one warmup and divide by the projected number of successful tasks. Each repeat uses its own warmup. The pooled result uses the mean of the three warmups. We never sum the four separate workload projections into a single bill. Hardware, energy and review time are excluded.

**The decision applies to the whole role.** At both prices, each workload must save at least 30% per success with first-pass accuracy holding or improving overall and separately in all three repeats. Zero successes leave cost per success undefined. Missing usage, inconsistent results or a failed workload rule out deployment for that client. A pass on one workload cannot justify selectively using the role. There is no task selector in this experiment.

## Verify or collect

Use Node.js 22 or 24 to validate the frozen inputs, trial order, usage, review votes, grades and prices without running a model.

```sh
node eval/agent/common/run.mjs audit
node eval/agent/common/report.mjs verify
node --test test/common.test.mjs test/common-results.test.mjs test/agent-results.test.mjs
```

For an independent run, use a new trusted checkout and the [pinned prerequisites](../prefix/README.md#collect-new-observations). The client layout and stock role must match. Set `APE_CLAUDE_BIN` to the native binary if needed. First run the isolated mock check. Only collect if it passes.

```sh
node eval/agent/common/client.mjs
node eval/agent/common/run.mjs collect
node eval/agent/common/report.mjs blind
```

Give each reviewer only their own `common-review-N.local.json` under `.agent-local/trials/`. Fill just the four binary `checks` digits in rubric order (1 for pass and 0 for fail). After all three reviews, run `node eval/agent/common/report.mjs score`. Run `node eval/agent/common/diagnose.mjs` with those same local records to repeat the error analysis. Keep the generated answers, local result and logs private. Preserve interrupted blocks and report any missing usage. The restricted grader is for synthetic code only. Use an external sandbox for untrusted code.
