# Can automatic task checks lower the cost of a correct answer?

[Try the selector and your token prices](https://dattadhebe.github.io/agent-prompt-engineer/agents/#checks) · [Frozen design](plan.json) · [All measurements and votes](results.json)

**Keep the original instructions for both clients.** Codex used 64.3% fewer tokens and passed 20/72 tasks versus 18/72 originally. It lost both previously correct repairs and fell from eight correct drafts to three. Claude Code passed 16/48 versus 12/48 on the complete pairs. An interrupted baseline prevents a full Claude Code cost comparison.

## Correct tasks and cost per success

Read each pair as original → experimental. Six tasks per workload ran in each round. Codex includes rounds 1, 2 and 3 (18 attempts per setup and workload). **Claude Code includes only rounds 2 and 3 (12 attempts). Its whole-study savings are unknown.** The cost column uses discounted reads. Both change columns refer to estimated cost per success. Gains and losses count paired attempts that changed from incorrect to correct or vice versa. There were no retries, so first and eventual pass counts are identical.

| Client and workload | First passes by round | Total passes | Estimated cost per success | Discounted reads | Full price | Gained / lost | Decision |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Codex code repairs | 1→0, 0→0, 1→0 | 2→0 | $0.023027 → undefined | undefined | undefined | 0 / 2 | Accuracy fell |
| Codex extraction | 1→3, 1→3, 2→4 | 4→10 | $0.010098 → $0.001119 | -88.9% | -85.6% | 6 / 0 | Passed here |
| Codex classification | 2→3, 1→2, 1→2 | 4→7 | $0.009427 → $0.001567 | -83.4% | -80.0% | 4 / 1 | Passed here |
| Codex writing | 3→1, 2→2, 3→0 | 8→3 | $0.005494 → $0.006137 | +11.7% | +6.7% | 1 / 6 | Accuracy fell |
| Claude Code repairs | 1→0, 0→1 | 1→1 | $0.025329 → $0.014838 | -41.4% | -41.0% | 1 / 1 | Inconclusive |
| Claude Code extraction | 1→1, 1→1 | 2→2 | $0.010853 → $0.005539 | -49.0% | -48.5% | 0 / 0 | Inconclusive |
| Claude Code classification | 1→3, 3→3 | 4→6 | $0.005013 → $0.001597 | -68.1% | -67.7% | 3 / 1 | Inconclusive |
| Claude Code writing | 3→4, 2→3 | 5→7 | $0.004596 → $0.001713 | -62.7% | -62.4% | 3 / 1 | Inconclusive |

Only Codex extraction and classification cleared both prices and every round. Extraction received no extra reminder. Classification attempts selected for a reminder improved from 3/9 to 6/9. Even the best workload still missed 8 of 18 requests. A lower cost per success does not guarantee reliable answers.

## When did a reminder appear?

These are first passes on the same paired tasks, grouped by whether the experimental setup added a reminder. Both groups received the shorter role in the experiment. A dash means there were no selected tasks. Comparing the groups cannot isolate the effect of a reminder.

| Client and workload | Selected for a reminder | No extra reminder |
| --- | ---: | ---: |
| Codex code repairs | 0 → 0 of 9 | 2 → 0 of 9 |
| Codex extraction | — | 4 → 10 of 18 |
| Codex classification | 3 → 6 of 9 | 1 → 1 of 9 |
| Codex writing | — | 8 → 3 of 18 |
| Claude Code repairs | 1 → 0 of 6 | 0 → 1 of 6 |
| Claude Code extraction | — | 2 → 2 of 12 |
| Claude Code classification | 3 → 5 of 6 | 1 → 1 of 6 |
| Claude Code writing | — | 5 → 7 of 12 |

## Usage in complete paired rounds

Each setup includes 72 attempts for Codex and 48 for Claude Code. The last column adds the warmups separately. The measured calls had no cache writes or tool charges.

| Client and setup | Fresh input | Cache reads | Output | Trial tokens | Estimated trial spend | Full price | Warmups |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex original | 120,499 | 263,889 | 4,833 | 389,221 | $0.166220 | $0.403720 | $0.015722 |
| Codex experimental | 29,394 | 105,348 | 4,286 | 139,028 | $0.057073 | $0.151886 | $0.005295 |
| Claude Code original | 79,752 | 1,032 | 2,458 | 83,242 | $0.089687 | $0.090616 | $0.003170 |
| Claude Code experimental | 37,884 | 1,032 | 2,334 | 41,250 | $0.047323 | $0.048252 | $0.001410 |

Codex used 64.3% fewer trial tokens and estimated trial spending fell 65.7%. In its two complete pairs, Claude Code used 50.4% fewer trial tokens and estimated trial spending fell 47.2%. These changes measure spending across all attempts. The cost per correct task also depends on how many passed.

## What happened in the missing round?

Claude Code exited with status 1 on the 12th original task in round 1, a writing request. The relay had a 300-second deadline. We could not establish why the client exited or how many tokens it used. We counted the failure and left the remaining 12 requests in that block unstarted. **No task was replaced.** The [continuation script](remaining.mjs) validated the recorded prefix and started only the eight untouched blocks in a new empty project with identical guides. Each block began with a cold cache as planned.

We planned 288 task attempts, started 276 and recorded 275 responses plus all 12 warmups. Both sides of the interrupted pair remain in the ledger. Here are the metered amounts at discounted prices for that pair.

| Claude Code, round 1 | Recorded passes / replies | Fresh input | Reads | Output | Measured trial spend | Warmup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Experimental | 8/24 | 18,871 | 515 | 1,120 | $0.023403 | $0.000702 |
| Original | 6/11 | 18,006 | 237 | 469 | $0.019906 | $0.001582 |

Including the failed request, original first passes in this round were 6/12. The measured original spending is a lower bound. The [report](interrupted.mjs) validates every row and review, excludes the incomplete pair from price projections and disqualifies Claude Code at both prices.

Across all 275 replies the JSON formatter stripped 5 outer fences. All five then passed. Three reviewers agreed unanimously on 267 of 272 writing criteria, including all four criteria on 63 of 68 distinct answers.

## How close were the code repairs?

A [separate check](diagnose.mjs) ran the ten tests on each proposed function individually. Every experimental Codex repair passed at least one test, but none passed all ten. The two lost complete repairs came from the group without an extra reminder. The grading rule requires a complete repair. Partial results earn no credit.

| Setup in complete rounds | Zero checks passed | 1–8 passed | 9 passed | All 10 passed |
| --- | ---: | ---: | ---: | ---: |
| Codex original | 6 | 8 | 2 | 2 |
| Codex experimental | 0 | 16 | 2 | 0 |
| Claude Code original | 2 | 9 | 0 | 1 |
| Claude Code experimental | 0 | 11 | 0 | 1 |

To repeat this diagnostic with the local synthetic runs, use `node eval/agent/checks/diagnose.mjs`. The tool also counts both sides of the interrupted round separately. Only aggregate counts leave the grader.

## How does a request get a reminder?

A fixed reminder asks the model to check a repair, a classification or a piece of writing. The [selector](../../../profiles/check-router.mjs) uses a five-way logistic regression over words, word pairs and simple format cues. It can abstain. The highest score must reach 0.45, and the text must pass a second set of checks for a self-contained request. Only a [fixed string](../../../profiles/verify-task.mjs) can become an instruction. User text never enters it.

1. We [froze the 24 tasks and an initial rule](https://github.com/DattaDhebe/agent-prompt-engineer/commit/d14da4e5f76cb8203a07f39e9b5605ba38d59bc2) before running the first language screen. That rule caught only 4 of 32 eligible requests and made no incorrect selections. It matched just two of the 24 tasks. We treated that first language screen as development data and made no model calls with the rule.
2. We trained locally on 285 synthetic examples across five earlier language panels. The benchmark requests, answers and private logs were excluded. We [froze the classifier](https://github.com/DattaDhebe/agent-prompt-engineer/commit/2d31495fcf83a23573463071815efa6bbe2c7961) before scoring it against [108 fresh requests](../../../test/fixtures/constraint-panel.json), including 60 ambiguous or unrelated controls. A topic was disabled for any wrong selection or zero correct matches.
3. We [committed the final plan](https://github.com/DattaDhebe/agent-prompt-engineer/commit/a5872c16b51f5e08f1777d9ef84577bf2483d065) before collecting answers. The schedule includes every task, including the 18 without extra reminders. The plan disqualifies both clients for a single wrong selection on these tasks.

| Reminder | Rule hits / 12 | Wrong selections | Learned hits / 12 | Wrong selections | Enabled for study | Tasks selected / 6 |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| Repair | 0 | 0 | 5 | 0 | Yes | 3 |
| Extraction | 5 | 1 | 6 | 1 | No | 0 |
| Classification | 1 | 0 | 4 | 0 | Yes | 3 |
| Writing | 4 | 2 | 9 | 0 | Yes | 0 |

The classifier correctly selected 24/48 eligible requests, compared with 10/48 for the original rule. Its one wrong selection disabled extraction. That left 18 correct matches on this panel. We used the panel to make that decision, so the remaining selections need a fresh test. On the 24 benchmark tasks the final selector matched six correctly and made no incorrect selections. It missed every writing task. These are English examples. There is no evidence for other languages.

## What changed inside the clients?

The original setup kept the stock role. Every experimental request and warmup used the [same shorter role](../common/role.mjs) as the [previous study](../common/README.md). The [relay](client.mjs) appended a selected reminder at the end of the Codex developer instructions or Claude Code role. Both sides kept the full user message, project guide, tool definitions, permissions, attribution and Git status reminder when present. An unknown stock role or changed layout invalidates the comparison.

Codex also used a [stable temporary path](../../../profiles/home.mjs) in each experimental block. Each invocation recreated an empty home. No files or answers carried over. Claude Code used a fresh random home in both setups. This experiment measures the whole combination. It cannot isolate the impact of a reminder from the shorter role, path choice or sampling variation.

Before collection we tested five requests in both setups on each native client, 20 sessions in total, with a mock that rejected inference. Only the three eligible requests received reminders in each experimental setup. The exercise verifies activation in isolated read-only sessions. The public launcher keeps the standard client instructions.

## How we compared costs and accuracy

Independent authors prepared six synthetic tasks per workload. We used Codex CLI 0.177.4 and Claude Code 2.1.351 on local `qwen2.5-coder:7b` with Ollama 0.40.22 and [pinned model and settings](../plan.json).

Each repeat uses 24 distinct requests in a rotated order shared across setups and clients. We reverse the order of clients and setups in the second repeat. Each setup and repeat starts with an empty model cache and one measured warmup. We use a fresh temporary client home for each request, one inference lane, a 12,288-token context and a ten-minute keepalive. Both setups have a 300-second relay timeout and a 330-second CLI timeout. No answer reuse, paid tools, supplementary prompts or retries.

- [Code repairs](code.json) must pass every applicable executable check. There are 60 checks across six JavaScript functions. All six original functions failed and all six reference repairs passed before collection.
- [Extraction and classification](exact.json) require an exact JSON object or one exact label after trimming surrounding whitespace. Both setups use the same [automatic JSON delivery rule](../automatic/README.md).
- [Writing](writing.json) must satisfy all four criteria by majority vote. Three independent AI reviewers each scored the distinct responses in a shuffled order with no information about client, cost, setup or repeat. Repeated answers to the same task share one review. Subjective grading and the small sample limit generalization.

Local Ollama issued no bill. The illustrative prices per million tokens are $1 for fresh input, $0.10 for cached input, $1.25 for cache writes and $4 for output. The second view prices all input at $1. Each workload projects 200 tasks. We scale its total spending, including failed attempts, to that volume, add one warmup and divide by the projected number of successful tasks. Each repeat uses its own warmup. The pooled result uses the mean of the three warmups. We never sum the four separate workload projections into a single bill. Hardware, energy and review time are excluded.

**The decision applies to the whole experiment.** At both prices, each workload must save at least 30% per success with first-pass accuracy holding or improving overall and separately in all three repeats. Zero successes leave cost per success undefined. Missing usage, inconsistent results or a failed workload rule out deployment for that client. A pass on one workload cannot justify selectively using the role. The rule applies to every experimental request.

## Verify or collect

Use Node.js 22 or 24 to validate the frozen inputs, trial order, usage, review votes, grades and prices without running a model.

```sh
node eval/agent/checks/run.mjs audit
node eval/agent/checks/interrupted.mjs verify
node --test test/check-router.test.mjs test/check-preview.test.mjs test/checks.test.mjs test/checks-results.test.mjs test/agent-results.test.mjs
```

The interrupted report checks the exact recorded stop. Its local commands are `node eval/agent/checks/interrupted.mjs blind` and, after review, `node eval/agent/checks/interrupted.mjs score`.

A complete run uses the original scoring script. For an independent full run, use a new trusted checkout and the [pinned prerequisites](../prefix/README.md#collect-new-observations). The client layout and stock role must match. Set `APE_CLAUDE_BIN` to the native binary if needed. First run the isolated mock check. Only collect if it passes.

```sh
node eval/agent/checks/client.mjs
node eval/agent/checks/run.mjs collect
node eval/agent/checks/report.mjs blind
```

Give each reviewer only their own `checks-review-N.local.json` under `.agent-local/trials/`. Fill just the four binary `checks` digits in rubric order (1 for pass and 0 for fail). After all three reviews, run `node eval/agent/checks/report.mjs score`. Keep the generated answers, local result and logs private. Preserve interrupted blocks and report any missing usage. The restricted grader is for synthetic code only. Use an external sandbox for untrusted code.
