# Did shorter instructions help on new Codex repairs?

**Inconclusive.** The original setup completed 12 of the [72 planned attempts](plan.json). During warmup for the second setup, the Codex client timed out before returning usage. No candidate repairs ran. Its cost and accuracy are unknown. The regular launcher keeps the original instructions.

[Explore the results](https://dattadhebe.github.io/agent-prompt-engineer/agents/#brief) · [12 grades and the interrupted warmup](interrupted.json) · [Frozen cases and 113 executable checks](tasks.json)

## What finished

| First round | First passes | Eventual passes | Cost per success with discounted reads | With full-price reads |
| --- | ---: | ---: | ---: | ---: |
| Original | 2/12 | 2/12 | $0.014681 | $0.034474 |
| Candidate | No attempts | No attempts | Unknown | Unknown |

The two correct repairs were `solo-04` and `solo-05`. We verified the grades twice with the [same restricted grader](../code-grade.mjs). All ten failures count. There were no retries. The remaining 60 tasks and four later warmups never started. Each study uses different tasks, so comparing this baseline with a candidate from the [earlier study](../brief/README.md) would give an invalid saving.

| Metered calls | Fresh input | Cache reads | Output | Total tokens | Estimated spend with discounted reads |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original warmup | 5,227 | 0 | 2 | 5,229 | $0.005235 |
| Original repairs | 20,309 | 43,984 | 1,085 | 65,378 | $0.0290474 |

The interrupted warmup has a recorded block header and no usage record. Its cost remains unknown. Both warmups use standard instructions. The timeout gives no evidence about the speed or quality of the shorter role.

## Why the selector stays off

The [original experiment](../brief/README.md) used four types of request in one cache. Only Codex code repairs passed every check in that study. We [froze a repair-only follow-up](https://github.com/DattaDhebe/agent-prompt-engineer/commit/5ba906048e882a4e9e565f771eccab8af41c9ad3) to test the same selector, role and client on new cases. An offline check showed the selector would have activated on four of the 12 new tasks.

On a [separate language test](../../../test/fixtures/solo-intent.json), the selector recognized 10 of 15 eligible requests. It also selected two of 30 other requests. One asked for two functions. One needed a missing build log. Either error rules out automatic use even if the cost target holds.

### Can a stricter rule avoid the mistakes?

We tried a [narrower rule](../../../profiles/repair-screen.mjs) that can only veto a coding role. It looks for one function declaration, a behavioral constraint and a request for the corrected code. It rejects signs of outside dependencies and extra work. On the 45 cases we already knew about it avoided both mistakes, but it recognized only 2 of 15 eligible requests.

We set a minimum of 8 of 16 eligible requests and zero false selections before scoring [48 fresh requests](../../../test/fixtures/repair-screen.json) written independently of the implementation. No model inference was needed to score either selector.

| Rule | Eligible repairs selected | Other requests selected by mistake |
| --- | ---: | ---: |
| Original | 10/16 | 10/32 |
| Stricter | 1/16 | 2/32 |

The stricter rule still selected a request that needed an unavailable style guide and one that depended on a team's meeting decision. It failed both criteria. These are task selection results. They do not measure code quality or savings. [Try both rules offline](https://dattadhebe.github.io/agent-prompt-engineer/agents/#brief).

## Method

The [plan](plan.json) specifies Codex CLI 0.177.4 with local `qwen2.5-coder:7b` and Ollama 0.40.22. Each read-only request contains a buggy function. It must pass every executable check. The planned comparison pairs the same task order, project rules, tools, permissions, model, reasoning defaults and cache conditions. Each setup starts a repeat with an empty model cache and one warmup. Each request uses a fresh client home. The three planned rotations would put the candidate first in the second repeat. We preserved the interruption and stopped without a replacement run.

These are estimates for 200 tasks per setup. The local model issued no bill. We used illustrative prices per million tokens of $1 for new input, $0.10 for cached reads, $1.25 for writes and $4 for output. The alternative prices all input at $1. There were no recorded cache writes or paid tool calls. The cost per correct baseline repair equals trial spend plus 12/200 of the measured warmup, divided by two successful repairs. Hardware, power and reviewer time are excluded.

To qualify, a change needs at least 30% lower cost per success and no first-pass accuracy decline overall and in each repeat at both prices in both studies. A wrong selection, a missing comparison or unknown usage rules it out. No conclusions about hosted models or multi-turn project editing follow from this test.

## Reproduce

Use Node.js 22 or 24 to check the frozen schedule, public measurements, cost projections and language tests offline.

```sh
node eval/agent/solo/run.mjs audit
node eval/agent/solo/interruption.mjs verify
node eval/agent/solo/screen.mjs
node --test test/solo.test.mjs test/brief.test.mjs test/agent-results.test.mjs
```

The [original runner](run.mjs) requires all six complete blocks for a comparison. Its full verifier deliberately cannot accept this interrupted study. The [interruption report](interruption.mjs) verifies only the completed baseline, preserving unknown usage as `null`. Public records include counts, grades and run identifiers. Raw answers and logs stay local.

For an independent run, use a new trusted checkout, Git, the pinned Codex client, Ollama and the [same model digest](../plan.json). Run `node eval/agent/solo/run.mjs collect`, then `node eval/agent/solo/run.mjs score` only if collection finishes. Keep the results in `.agent-local/trials/`. Preserve any interruptions. The restricted grader is designed for synthetic cases. Untrusted code requires external sandboxing.
