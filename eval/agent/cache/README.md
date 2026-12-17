# Reusing the prompt prefix across fresh sessions

**Keep the regular launcher.** Codex reused more input, but its first-pass count dropped from 23 to 22 out of 60. Claude Code passed 19 → 20. It had fewer cache reads and lost both of its classification passes. No workload met all the requirements for adoption.

[Change the cache price](https://dattadhebe.github.io/agent-prompt-engineer/agents/#reuse) · [Inspect the measurements](results.json) · [Read the frozen plan](plan.json)

## What changed

| Agent and setup | Fresh input | Cache reads | Output | Total tokens | Estimated cost of 60 calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex, random path | 99,499 | 219,903 | 2,642 | 322,044 | $0.132057 |
| Codex, stable path | 6,153 | 313,500 | 2,731 | 322,384 | $0.048427 |
| Claude Code, random path | 33,066 | 67,320 | 2,620 | 103,006 | $0.050278 |
| Claude Code, stable path | 32,946 | 67,080 | 2,504 | 102,530 | $0.049670 |

These are measured trial tokens at illustrative rates of $1 per million fresh input tokens, $0.10 for reads and $4 for output. There were no cache writes. With a 90% read discount, estimated Codex trial spend fell 63.3%. Fresh input fell 93.8%, while total token usage **rose by 340**. The local service issued no bill. This table excludes the separate warmup, which is included below.

## Accuracy and cost per success

Each row covers 15 attempts per setup. The three pairs show original → stable first passes out of five. Estimated cost per success includes all failed calls and a warmup amortized over 200 projected tasks. The last column recalculates the change in cost per success with all input at the fresh rate. A positive number means more expensive. A zero-success arm has no defined cost per success.

| Client | Workload | First passes per repeat | Total passes | Cost per success with discounted reads | Without discount |
| --- | --- | --- | --- | --- | ---: |
| Codex | Code fixes | 5 → 4, 2 → 3, 4 → 4 | 11 → 11 | $0.003187 → $0.001294 | +0.3% |
| Codex | Extraction | 2 → 3, 4 → 1, 2 → 3 | 8 → 7 | $0.004195 → $0.001786 | +14.3% |
| Codex | Classification | 0 → 0, 0 → 1, 0 → 1 | 0 → 2 | Undefined → $0.004902 | Undefined |
| Codex | Writing | 1 → 1, 1 → 0, 2 → 1 | 4 → 2 | $0.008550 → $0.006729 | +100.8% |
| Claude Code | Code fixes | 3 → 4, 3 → 5, 5 → 4 | 11 → 13 | $0.001335 → $0.001107 | −16.4% |
| Claude Code | Extraction | 1 → 1, 0 → 1, 1 → 1 | 2 → 3 | $0.006336 → $0.004213 | −33.5% |
| Claude Code | Classification | 1 → 0, 1 → 0, 0 → 0 | 2 → 0 | $0.005089 → Undefined | Undefined |
| Claude Code | Writing | 1 → 1, 1 → 2, 2 → 1 | 4 → 4 | $0.003304 → $0.003242 | −1.1% |

Codex code repairs looked 59.4% cheaper overall at the discounted rate. The first repeat lost a pass. Extraction looked 57.4% cheaper, but three passes disappeared in the middle repeat. Claude Code extraction looked 33.5% cheaper overall with the discount, yet the second repeat had no original successes. The dashboard keeps these results separate by repeat.

## Why the path matters

The local launcher creates a clean CLI home for each independent request. Codex includes that folder path in its developer instructions. In a check using fresh sessions with the same synthetic task, a six-character random suffix broke a shared prefix before the project instructions. At the same path the developer text was identical. Claude Code had a different variable near the start of its context when the task changed.

The [isolated home helper](../../../profiles/home.mjs) creates a new random private parent for a block of tasks. Each call creates a new empty child directory, which is removed after the call. An occupied path fails closed. No client settings, conversation history, past answers or login state pass to the next call. The address is the only part that repeats. The local model can reuse computation for text it has already processed.

The default local launcher continues to use independent random paths. A cache discount might apply to some providers and workloads. A lower estimate under that discount cannot establish a reduction in the number of tokens sent, a provider bill or performance in a hosted session.

## Protocol and limitations

We [froze the comparison](https://github.com/DattaDhebe/agent-prompt-engineer/commit/092dc3781c6f2fac75ed08f888dc8047eee26aff) after seeing cache counts in the mixed experiment and before inspecting grades or answers. During the first study, process metadata showed background Git fetches of a public OpenAI catalog from temporary Codex homes. Some requests took minutes to finish. Before starting the cache comparison we [amended the plan](https://github.com/DattaDhebe/agent-prompt-engineer/commit/e1d8ffad7615c2d6695dda11eb17f62fc63ef856) and restricted [Git transports](https://git-scm.com/docs/git) in the isolated Codex child. The user's Git configuration stays unchanged.

Both Codex arms use that restriction. We collected a **separate** Codex control to keep them matched. Claude Code was unchanged and shares the [original mixed control](../mixed/results.json). The 180 new attempts consist of the new Codex control and both stable-path arms. With the 60 shared Claude Code attempts, this comparison covers 240 scored calls. Warmups are additional and are charged once per arm over 200 projected future requests.

Both arms use the [same 20 synthetic tasks](../mixed/tasks.json), three rotations of the same schedule, a new Git project with the same instructions, fresh read-only clients, and the same [versions, model digest, default reasoning settings, grading and illustrative rates](../plan.json). Each block starts its own local server with no loaded model, 12,288 tokens of context, a single lane and a ten-minute keepalive. We check the project guide, user request, available tools, runtime and cache counters. We grade raw replies. Every attempt counts, including incorrect replies. No retries, external inference, extra model requests or billed tools are part of the comparison.

This is a sequential comparison. The random-path runs came first. The working directory and isolated parent name vary between blocks. There are only five distinct tasks per workload and sampling can change the answers. Repricing cache reads at the full input rate is a sensitivity check on these runs. It cannot predict what an actual series of cold starts would generate. No speed or energy claim follows from these counters.

For a given client, workload and price, the 30% test requires lower or equal first-pass error and at least 30% lower cost per success overall and in every repeat. We also require more cache reads. A repeat with zero successes in either arm leaves the cost comparison inconclusive. We require an independent replication before deployment.

## Verify or collect

Run `node eval/agent/cache/report.mjs verify` offline from the repository root. It checks the frozen inputs, client settings, trial order, all usage records, both sets of scores and the shared baseline. The [public results](results.json) omit generated answers. Use the [slider](https://dattadhebe.github.io/agent-prompt-engineer/agents/#reuse) to change the price of a cache read while holding the measured attempts, fresh input rate, output rate and setup charge fixed.

To collect both studies from scratch, follow the [joint instructions](../mixed/README.md#reproduce-both-comparisons). The cache command also accepts `control`, `codex` or `claude` for individual blocks. The control block is the random-path Codex run. The other two are stable-path runs. Do not combine partial or interrupted runs with complete ones.
