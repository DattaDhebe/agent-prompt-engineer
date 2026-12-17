# Can different tasks reuse the same instructions?

[Compare the prices](https://dattadhebe.github.io/agent-prompt-engineer/agents/#prefix) · [Frozen design](plan.json) · [All 240 attempts and 12 warmups](results.json)

**Leave the regular launcher in place.** Codex data extraction was the only comparison to pass at both prices in all three repeats. With the existing JSON formatter on both sides, it went from two to three correct answers out of five each time. At the assumed discount the estimated cost per correct answer fell 76.4%. With reads priced as fresh input, it fell 33.3%. On [16 independent extraction requests](../recheck/README.md) the full-price saving fell to 9.1%, below the required 30%.

## Accuracy and cost per success

This table uses the existing JSON formatter in both setups. Each pair shows original → candidate first passes. Each repeat has five tasks. Each setup includes one measured warmup per 200 future tasks. The cost column uses the 90% read discount. A zero-success setup has no defined cost per success.

| Client and workload | First passes by repeat | Total out of 15 | Estimated cost per correct task | Decision |
| --- | --- | ---: | ---: | --- |
| Codex code repairs | 0→0, 0→0, 0→0 | 0→0 | Undefined → undefined | No successful repairs |
| Codex extraction | 2→3, 2→3, 2→3 | 6→9 | $0.005414 → $0.001279 | Passed here only |
| Codex classification | 2→2, 3→2, 1→3 | 6→7 | $0.005067 → $0.001349 | Lost one in repeat 2 |
| Codex writing | 0→0, 1→0, 0→1 | 1→1 | $0.033262 → $0.012046 | Zero passes in some repeats |
| Claude Code repairs | 1→2, 0→1, 0→0 | 1→3 | $0.027402 → $0.002796 | Zero passes in some repeats |
| Claude Code extraction | 3→2, 3→3, 2→3 | 8→8 | $0.003324 → $0.000719 | Lost one in repeat 1 |
| Claude Code classification | 3→3, 2→3, 3→2 | 8→8 | $0.003059 → $0.000454 | Lost one in repeat 3 |
| Claude Code writing | 1→1, 1→0, 1→0 | 3→1 | $0.008725 → $0.005514 | Lost two, with zero passes in repeats 2 and 3 |

In the Codex extraction comparison the three gains came from two distinct questions. The candidate recovered the tent task twice and the studio task once. No original pass was lost. Both missed the orchard task all three times. Sampling varied, so the measurements do not prove that cache reuse caused the accuracy gain.

**Scoring without the formatter changes the conclusion.** Raw extraction passed 2→3 times in Codex and 0→0 in Claude Code. With the formatter only on the candidate, these became 2→9 and 0→8. Both alternative comparisons had at least one repeat with zero original passes. Neither supports a cost claim. Of the 14 Codex and 18 Claude Code replies unwrapped across both setups, four and two respectively still had wrong content.

For writing, the three blinded reviewers agreed unanimously on 234 of 240 criteria and all four criteria for 54 of 60 distinct answers. Six answers passed all four criteria by majority. The small sample and subjective grading limit generalization.

### Why code repair needs more work

We reran the original grader on all 60 code answers and reproduced every judgment. Five reference solutions passed all 40 tests and all five broken functions failed. Of 30 Codex replies, 21 included the text `function solve(` outside the format accepted by the grader. A [separate diagnostic](diagnose.mjs) found six failed replies per client with exactly one JavaScript or plain code block surrounded by extra text. Just one block per client passed its tests in isolation. Removing surrounding commentary would leave most failures unresolved. The original grades stand.

## Where spending changed

Both clients used less fresh input on each workload in all three repeats. This did little to the total number of tokens. The table covers the 60 measured tasks per setup. Warmups appear separately. There were no retries, additional model calls, cache writes, paid tools or missing usage records.

| Setup | Fresh input | Cache reads | Output | Total tokens | Trial cost with discounted reads | With full-price reads | Three warmups |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex original | 97,819 | 219,901 | 2,747 | 320,467 | $0.130797 | $0.328708 | $0.015715 |
| Codex stable path | 4,644 | 313,140 | 2,305 | 320,089 | $0.045178 | $0.327004 | $0.015721 |
| Claude Code original | 97,039 | 1,292 | 1,749 | 100,080 | $0.104164 | $0.105327 | $0.004750 |
| Claude Code stable prefix | 4,644 | 91,920 | 2,248 | 98,812 | $0.022828 | $0.105556 | $0.004656 |

At the assumed 90% read discount, trial spending fell 65.5% for Codex and 78.1% for Claude Code. At full input prices, spending fell 0.5% for Codex and rose 0.2% for Claude Code. These figures exclude setup and do not account for the number of correct answers.

## Why start over before every repeat?

The [earlier test](../cache/README.md) kept the model running across three passes through the same requests. In the Claude Code control, the first 20 tasks reused 436 input tokens. The next two sets reused 33,442 each. A repeated request can hit the cache all the way to its last token. That tells us little about a new request.

This time, every repeat started a separate empty local server for each client and setup. Each server received one warmup followed by **20 different requests**. The local model could reuse computation on the common prefix. No client inherited a chat, answer, login or configuration from another task. The optimizer did not change a word of the user's request or the project guide.

- **Codex** includes the path of the client home in its developer context. The control uses a new random path every time. The candidate [creates a new empty home](../../../profiles/home.mjs) at the same path within one block, checks that it did not already exist and removes it after each call.
- **Claude Code** adds a system header containing a client version and prompt fingerprint. Only the local candidate child sets [`CLAUDE_CODE_ATTRIBUTION_HEADER=0`](https://code.claude.com/docs/en/env-vars). The [observer](probe.mjs) checks for the header in the control and its absence in the candidate. Both use new random home paths. Anthropic says this setting does not affect direct Anthropic API caching.

## What the comparison counts

We [froze the code, cases and controls](https://github.com/DattaDhebe/agent-prompt-engineer/commit/8ae8152948d49544a4a85ced97c8e74576fb206a) before measuring the [20 synthetic tasks](tasks.json). Each repeat rotates the order. The middle repeat reverses the order of clients and setups. In each setup we used the same temporary Git root, standard installed rules, pinned tool definitions, default reasoning settings and local model. These were fresh, read-only Codex CLI 0.177.4 and Claude Code 2.1.351 sessions with the same local `qwen2.5-coder:7b` on Ollama 0.40.22. The [base plan](../plan.json) pins the model digest. The [Codex adapter](../../../profiles/ollama.mjs) preserves developer instructions. We used one local inference lane and 12,288 tokens of context.

The main comparison runs the existing [automatic JSON formatter](../automatic/README.md) on **both** setups. This isolates changes to the prefix. The dashboard also scores both raw responses and compares a raw control with a candidate using automatic JSON. All three views use the same 240 attempts. Each response pays for all its tokens in each comparison. Only extraction grades can differ across views.

Code repairs must pass every executable test for the returned function. These are read-only code answers with 40 test inputs across five repairs. Classification requires an exact label. Extraction requires one JSON object with matching keys, types and values. For writing, three independent AI reviewers see the task, answer and four criteria without the client, setup, cost or repeat. Each criterion needs two votes. A pass requires all four. Identical answers to a task share one grade. These judgments involve interpretation.

Prices are illustrative, in USD per million tokens. Fresh input costs $1, reads $0.10, writes $1.25 and output $4. The sensitivity check prices reads at $1 on the same calls. The slider checks whole percentages between 0% and 100% of the fresh rate. The model issued no bill. Hardware, power, reviewer time and development are outside these projections.

Every workload projects 200 future tasks. For each setup, the pooled calculation charges the mean of three warmups once. Each repeat instead uses its own measured warmup once. The mean task cost includes every failure. Divide projected cost by projected successes. Zero successes leave cost per correct answer undefined. Each comparison must keep first-attempt accuracy at least level, cut cost per correct answer by 30% or more, increase cache reads and reduce fresh input overall and in every repeat. Opposing decisions across repeats are inconclusive. Enabling a change also needs both price checks and independent replication.

The development [probe](probe.mjs) used eight additional calls per client, including two warmups. Codex used 15,230 fresh input, 26,650 cached input and 57 output tokens ($0.018123 at discounted prices). Claude Code used 7,846 fresh input, 4,662 cached input and 29 output tokens ($0.008428). These separate prompts informed the experiment. Users do not run them to start a session.

## Verify offline

Use Node.js 22 or 24 from the project root.

```sh
node eval/agent/prefix/run.mjs
node eval/agent/prefix/report.mjs verify
node --test test/prefix.test.mjs test/prefix-report.test.mjs test/agent-results.test.mjs
```

The checks cover the study inputs, isolated client setting, order, charges, three votes per answer, both prices, all three views and every whole percentage on the slider. Published results contain usage and grades, without generated answers. Regrading the answers requires another local run.

## Collect new observations

Use a clean trusted checkout, Git, the pinned native clients, Ollama and the installed local model. Set `APE_CLAUDE_BIN` if the native Claude Code executable is outside PATH. The collector uses loopback only. No API credentials are needed. It skips verified completed blocks and refuses to overwrite a partial one. Preserve interrupted records. A failure without usage cannot be counted as free.

```sh
node eval/agent/prefix/run.mjs collect
node eval/agent/prefix/report.mjs blind
```

Give each independent reviewer only one of the three `prefix-review-N.local.json` forms under `.agent-local/trials/`. Fill only the four-digit `checks` field in rubric order, using 1 for pass and 0 for fail. Run `node eval/agent/prefix/report.mjs score` to create `prefix-results.local.json`. The code grader runs synthetic functions in a restricted child process. Use an external sandbox for untrusted submissions. Keep all working files private. Sampling and cache behavior can vary.

After collection, `node eval/agent/prefix/diagnose.mjs` runs the separate code diagnostic locally. It prints aggregate counts only.
