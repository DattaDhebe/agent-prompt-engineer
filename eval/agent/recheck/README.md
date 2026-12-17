# Does cache reuse still help on new extraction requests?

[Compare both studies](https://dattadhebe.github.io/agent-prompt-engineer/agents/#recheck) · [Frozen plan](plan.json) · [192 graded attempts and 12 warmups](results.json)

**Keep the regular launcher.** Codex got three more answers right, but the estimated saving at full input prices fell from 33.3% in the [first study](../prefix/README.md) to 9.1% here. Claude Code lost two correct answers. Neither client met all the conditions for changing the cache settings.

## First attempts and cost per correct answer

Each pair shows original → candidate. The two setups use the same [automatic JSON formatter](../automatic/README.md). Each repeat contains 16 tasks. There were no retries, so first and eventual successes are identical.

| Client | First passes by repeat | Total out of 48 | Cached reads at 10% of fresh input | Cached reads at full price |
| --- | --- | ---: | ---: | ---: |
| Codex | 10→12, 11→11, 10→11 | 31→34 | $0.003340 → $0.001055 | $0.008448 → $0.007681 |
| Claude Code | 9→9, 9→8, 9→8 | 27→25 | $0.003122 → $0.000712 | $0.003157 → $0.003354 |

- **Codex** gained five passes and lost two on matched attempts. Estimated savings were 68.4% with discounted reads, ranging from 65.2% to 71.5% by repeat. At full price the range was 0.2% to 17.2%. Of 101 whole percentage points tested, only read prices from 0% through 38% of the fresh rate cleared every repeat.
- **Claude Code** gained no passes and lost two. The estimated saving of 77.2% with discounted reads came with lower accuracy in two repeats. At full price the cost per correct answer rose 6.3%. No tested price offsets an accuracy loss.

The original study mixed five extraction requests with code, classification and writing. This follow-up ran 16 different extraction requests per repeat. Compare the setups within each study. The task mix changed, and sampling can affect grades. These observations cannot establish that caching caused a particular answer to change.

## What did the formatter contribute?

The same measured replies can also be graded before and after removing a single Markdown fence around a requested JSON object. This local operation uses no extra model tokens. It cannot fix a wrong value. Two of the 24 replies unwrapped in the Claude Code candidate still failed.

| Client and setup | Raw passes | After formatting | Attempts |
| --- | ---: | ---: | ---: |
| Codex original | 17 | 31 | 48 |
| Codex candidate | 19 | 34 | 48 |
| Claude Code original | 4 | 27 | 48 |
| Claude Code candidate | 3 | 25 | 48 |

For raw replies alone, Codex lost one pass in the middle repeat. Claude Code had zero candidate passes in the first repeat, so that repeat's cost per success is undefined. Comparing the raw original to a formatted candidate would combine both changes. The dashboard labels these two alternative views as diagnostics. Neither decides whether to enable cache reuse.

## Usage and pricing

| Setup | Fresh input | Cache reads | Output | Trial tokens | Cost of all three warmups |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex original | 77,955 | 175,924 | 1,687 | 255,566 | $0.015705 |
| Codex stable path | 3,555 | 250,320 | 1,508 | 255,383 | $0.015705 |
| Claude Code original | 77,326 | 1,046 | 1,620 | 79,992 | $0.004741 |
| Claude Code stable prefix | 3,555 | 73,392 | 1,633 | 78,580 | $0.004647 |

Trial totals exclude warmups. Most of the change moved input into the cache. Tokens fell by 183 for Codex and 1,412 for Claude Code. There were no interrupted attempts, cache writes, extra calls, retries or tool charges in this study.

The local model issued no bill. We estimated USD per million tokens at $1 for fresh input, $4 for output, $0.10 for reads and $1.25 for writes. The full-price check reprices the same observed reads at $1. These estimates exclude hardware, power and development time.

For a projection of 200 tasks, multiply the average spend per attempt including failures by 200, add one warmup and divide by the expected number of successes. The pooled projection uses the mean of the three measured warmup costs. Each repeat uses its own warmup. The decision requires at least 30% lower cost per success, no first-pass decline, more cache reads and less fresh input overall and in every repeat. Both studies must pass at both prices for the same client.

## Reproduce the comparison

We [froze the 16 synthetic requests and controls](https://github.com/DattaDhebe/agent-prompt-engineer/commit/befe4ffeee88532714a91e6066cd6c271c189ca7) before collection. Each answer must contain one JSON object with the exact keys, types and values in the [answer key](tasks.json). The [original protocol](../prefix/README.md#what-the-comparison-counts) pins the installed guide, developer instructions, client versions, tool definitions, model, settings and runtime. Codex CLI 0.177.4 and Claude Code 2.1.351 used local `qwen2.5-coder:7b` on Ollama 0.40.22.

Each setup started each repeat with an empty model cache, then one warmup and 16 different requests in rotating order. Each request used an empty client home in the same temporary Git project. The Codex candidate recreated that empty home at a stable path. The Claude Code candidate omitted the client header containing a request fingerprint. Both kept the user request intact. Each client ran 48 original and 48 candidate attempts.

Verify the public grades, token counts, schedule and costs offline with Node.js 22 or 24 from the repository root.

```sh
node eval/agent/recheck/run.mjs audit
node eval/agent/recheck/run.mjs verify
node --test test/recheck.test.mjs test/agent-results.test.mjs
```

To collect fresh answers, use a clean trusted checkout with the [same local prerequisites](../prefix/README.md#collect-new-observations). Run `node eval/agent/recheck/run.mjs collect` followed by `node eval/agent/recheck/run.mjs score`. The collector skips verified complete blocks and stops on a partial block. Preserve any interruption and account for its usage. Keep the raw replies and `recheck-results.local.json` in the ignored `.agent-local/trials/` directory. Only the usage, experiment identifiers and grades are public. Regrading answers requires a new local run.
