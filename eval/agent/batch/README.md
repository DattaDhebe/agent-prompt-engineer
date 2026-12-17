# Does grouping independent requests save money?

**Keep requests separate.** Grouping reduced total trial tokens by 36.8% for Codex and 32.1% for Claude Code. Both clients lost a first-pass code repair. The detector also selected seven requests that should have stayed separate. No workload cleared every check.

[Compare both clients and pricing options](https://dattadhebe.github.io/agent-prompt-engineer/agents/#batch) · [Frozen plan](plan.json) · [Numeric results](results.json)

## Results

Each client received the same 24 synthetic tasks three times in each setup. The 288 task evaluations used 236 measured model calls including two retries, plus four warmups. The table below excludes warmups. Input includes cache reads. Cost estimates use observed usage and illustrative rates, with no hosted bill.

| Client and setup | Calls | Fresh input | Cached input | Output | Total tokens | First passes | Final passes | Trial cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex individual | 72 | 116,761 | 263,883 | 2,960 | 383,604 | 30/72 | 30/72 | $0.154989 |
| Codex grouped | 45 | 75,012 | 164,926 | 2,409 | 242,347 | 32/72 | 32/72 | $0.101141 |
| Claude Code individual | 72 | 38,512 | 78,407 | 1,903 | 118,822 | 39/72 | 39/72 | $0.053965 |
| Claude Code grouped | 47 | 24,778 | 53,809 | 2,050 | 80,637 | 40/72 | 41/72 | $0.038359 |

The next table compares **estimated cost per correct task**. Each workload has 18 attempts per setup, with six tasks per repeat. Each projection includes one warmup spread over 200 requests. The last column reprices all input at the fresh rate using the same model replies. A positive saving means lower cost.

| Client | Workload | First passes per repeat | Estimated cost per success | Saving | Saving at fresh rates |
| --- | --- | --- | ---: | ---: | ---: |
| Codex | Code | 1→1, 2→1, 2→2 | $0.008320 → $0.007038 | 15.4% | 16.1% |
| Codex | Extraction | 4→3, 3→3, 2→4 | $0.004242 → $0.002712 | 36.1% | 38.5% |
| Codex | Classification | 4→5, 4→4, 5→5 | $0.002797 → $0.000970 | 65.3% | 67.6% |
| Codex | Writing | 2→0, 0→1, 1→3 | $0.013581 → $0.008543 | 37.1%* | 37.3%* |
| Claude Code | Code | 3→3, 4→4, 4→3 | $0.001304 → $0.001154 | 11.5% | 20.1% |
| Claude Code | Extraction | 3→3, 2→4, 2→4 | $0.001982 → $0.000828 | 58.2% | 55.1% |
| Claude Code | Classification | 5→4, 5→5, 5→5 | $0.000793 → $0.000173 | 78.2% | 59.7% |
| Claude Code | Writing | 2→3, 2→2, 2→0 | $0.002404 → $0.002645 | −10.0% | 4.0% |

\* Codex writing had zero passes in one setup in each of the first two repeats. The aggregate has a numeric cost, but those repeat comparisons are undefined.

**What changed on retries?** In the third Claude Code writing repeat, one two-task answer could not be split reliably. Both tasks counted as first-attempt failures. One individual retry passed. First passes fell from 6 to 5 across the three repeats. Final passes stayed at 6 and the cost per success increased 10.0% at observed rates. All other comparisons have identical first and final pass counts.

**Why keep the strongest results off?** Codex classified 14/18 correctly, up from 13/18, with six model calls instead of 18. It cleared the cost and accuracy tests in every repeat. The detector also selected a request dependent on earlier context in the separate language check. Claude Code extraction improved from 7/18 to 11/18, but the first repeat saved 29.8% at fresh prices and the detector selected three unsafe requests. The table reports whole workloads, including requests that the rule left unchanged. Independent generations and cache hits can vary even on identical prompts.

## Method

We [froze the rule, tasks and scoring](https://github.com/DattaDhebe/agent-prompt-engineer/commit/840010cf197c6f1d727e0b8dd89604c3521a96da) before collection. The [grouping rule](../../../profiles/batch.mjs) sees only the original text. In one trusted submission of six independent requests, it combines up to three adjacent requests of the same recognized type. Each original line stays intact inside a numbered prompt. A single response may expose information across tasks. Never combine submissions from different users, sessions or trust boundaries.

| Workload | Group sizes in each submission | Remaining single requests | Recognized on separate test | False selections |
| --- | --- | ---: | ---: | ---: |
| Code | 3 | 3 | 8/10 | 0 |
| Extraction | 3 | 3 | 8/10 | 3 |
| Classification | 3 and 3 | 0 | 5/10 | 1 |
| Writing | 2 | 4 | 6/10 | 3 |

The [72 independent recognition checks](../../../test/fixtures/batch-intent.json) included 40 eligible requests and 32 other requests. The rule missed dependencies on previous replies, multiple deliverables and a request involving external data. A false selection blocks deployment for the affected topic even if the cost comparison passes. Ambiguous requests must retain their original handling.

We rotated the order of the four submissions each repeat. Within a submission, order stayed fixed. The same code triple was repeated three times. There was no test of code pairs, arbitrary combinations or isolated requests. Each block used its own cold-start, single-lane local Ollama server and a warmup. Each model call used a fresh read-only CLI home. Codex ran individual first and Claude Code grouped first. We checked model digest, guide, developer instructions, tool signature and model residency. Both arms used the same [automatic JSON rule](../automatic/README.md) after splitting replies. See the [base settings](../plan.json) for client versions and model.

We ran the [code tests](code.json) on each returned JavaScript function, required exact [JSON and label answers](facts.json) and applied all four [writing criteria](writing.json). Three blinded AI reviewers independently marked 68 distinct replies across 72 writing evaluations. Identical replies for a task shared a grade. Reviewers agreed on 268 of 272 criteria and all four criteria for 64 replies. We took a majority on each criterion and required all four to pass. These judgments may differ from human review.

At illustrative prices per million tokens of $1 fresh, $0.10 cached, $1.25 cache writes and $4 output, measured trial spending fell 34.7% and 28.9% respectively. Cache writes and tool charges were zero. Individual and grouped warmups cost $0.005243 and $0.005238 for Codex and $0.001582 each for Claude Code. A separate development pilot used one warmup and four synthetic triples per client, with 26,768 total tokens for Codex and 8,503 for Claude Code. Development, grading, hardware and electricity are outside the deployment estimate.

Each shared call is counted once within its workload and repeat. A rejected shared response incurs its full cost plus all individual retry costs. Grading never triggers a retry. The [verifier](verify.mjs) checks call counts, membership and order, usage and first versus eventual outcomes. Savings must reach 30% with no first-pass decline overall and in each repeat, under both price assumptions, for each client and workload separately.

## Verify or reproduce

Check the published calculations offline with Node.js 22 or 24.

```sh
node eval/agent/batch/run.mjs audit
node eval/agent/batch/report.mjs verify
node --test test/batch.test.mjs test/agent-results.test.mjs
```

To regrade new outputs, use a clean checkout with Git, the pinned native clients and local Ollama model. If needed, point `APE_CLAUDE_BIN` at the native Claude Code executable. The collector refuses to overwrite existing trials.

```sh
node eval/agent/batch/run.mjs both
node eval/agent/batch/report.mjs blind
```

Give each of three independent reviewers only their own `.agent-local/trials/batch-review-N.local.json`. For each reply replace the empty `checks` value with four binary digits in rubric order. Use 1 for pass and 0 for fail. Keep the order and all other fields intact. Run `node eval/agent/batch/report.mjs score` to verify the forms and generate `.agent-local/trials/batch-results.local.json`. Only the numeric record and tool hashes are public. The public data supports recalculation of costs and outcomes. Keep prompts, answers, forms and logs local.
