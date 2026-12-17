# Does one repair reminder help on mixed tasks?

[Explore all three setups](https://dattadhebe.github.io/agent-prompt-engineer/agents/#lean) · [Frozen plan](plan.json) · [Usage, grades and anonymous votes](results.json)

**Keep the standard role in both clients.** The revised role lowered estimated cost per correct extraction while both clients kept 18/24 passes. It lost writing passes in both clients and four classifications in Codex. This fails the project’s combined accuracy and cost goal.

The [earlier feedback study](../revision/README.md) suggested that a reminder for writing might be hurting unrelated answers. On 32 new tasks, we tested a fixed short role with just a conditional reminder for function-only repairs. It told the model to check boundaries and return the entire function without commentary. The reminder appeared on every request. No classifier or second model was needed.

**The reminder added zero correct repairs.** Compared with the short role alone, it lost three classifications in Codex and gained five in Claude Code. A change aimed at one task can affect others.

## Standard → revised results

Each cell in the rounds column gives the standard and revised first passes out of eight. Costs are estimated USD per success with discounted cache reads. The next two columns show the change at the discounted rate and with every input token at full price. The checks require cost and first-pass accuracy to hold in each round and overall.

| Client and workload | Rounds 1, 2, 3 | Passes / 24 | Cost per success | Savings | Full price | Passes checks |
| --- | --- | --- | --- | ---: | ---: | --- |
| Codex · repair | 0→1, 0→1, 0→1 | 0→3 | Undefined → $0.008057 | Undefined | Undefined | No |
| Codex · extraction | 6→6, 6→6, 6→6 | 18→18 | $0.003010 → $0.000555 | 81.6% | 62.3% | Yes |
| Codex · classification | 7→5, 7→6, 7→6 | 21→17 | $0.002442 → $0.000415 | 83.0% | 55.1% | No |
| Codex · writing | 3→3, 3→2, 4→3 | 10→8 | $0.005786 → $0.001712 | 70.4% | 50.7% | No |
| Claude Code · repair | 1→1, 1→1, 1→1 | 3→3 | $0.020227 → $0.012779 | 36.8% | 36.5% | Yes |
| Claude Code · extraction | 6→6, 6→6, 6→6 | 18→18 | $0.002381 → $0.001232 | 48.3% | 47.7% | Yes |
| Claude Code · classification | 6→6, 6→6, 6→6 | 18→18 | $0.002229 → $0.001067 | 52.1% | 51.6% | Yes |
| Claude Code · writing | 4→3, 3→3, 3→3 | 10→9 | $0.004607 → $0.002842 | 38.3% | 37.8% | No |

**Accuracy limits.** The Claude Code repair result clears the relative checks with only 3/24 correct answers in each setup. In classification, Claude Code gained three passes and lost three on different paired attempts. Codex repairs had no standard passes. Both writing comparisons are inconclusive across rounds and lose passes overall. These are eight distinct tasks per workload tested three times. Repeating a task does not make it an independent new example.

## What changed with just the reminder?

The [Short → Revised view](https://dattadhebe.github.io/agent-prompt-engineer/agents/#lean) keeps the role and client home strategy fixed and changes only the repair clause. Positive cost changes indicate a more expensive success in the revised setup.

| Client and workload | Standard → short → revised passes / 24 | Short → revised cost change, discounted | Full price |
| --- | --- | ---: | ---: |
| Codex · repair | 0 → 3 → 3 | −8.2% | −2.2% |
| Codex · extraction | 18 → 18 → 18 | +1.1% | +1.6% |
| Codex · classification | 21 → 20 → 17 | +18.8% | +19.6% |
| Codex · writing | 10 → 8 → 8 | +0.7% | +1.5% |
| Claude Code · repair | 3 → 3 → 3 | +3.6% | +3.5% |
| Claude Code · extraction | 18 → 18 → 18 | +3.8% | +3.8% |
| Claude Code · classification | 18 → 13 → 18 | −25.9% | −26.0% |
| Claude Code · writing | 10 → 9 → 9 | +3.5% | +3.5% |

## Attempts and usage

All 576 attempts and 18 warmups returned usage. The two Codex meters agreed on all 297 calls. Each row includes 96 attempts, including incorrect answers. No cache writes occurred. The last column includes amortized warmups. This mix of tasks cannot qualify a client by itself.

| Client and role | Passes / 96 | Fresh input | Reads | Output | Task cost | Three warmups | Cost per pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex standard | 49 | 169,511 | 351,851 | 12,994 | $0.2566721 | $0.015988 | $0.005290 |
| Codex short | 49 | 11,584 | 176,168 | 6,678 | $0.0559128 | $0.005565 | $0.001159 |
| Codex revised | 46 | 11,584 | 179,272 | 6,124 | $0.0540072 | $0.005662 | $0.001194 |
| Claude Code standard | 49 | 159,633 | 2,055 | 7,285 | $0.1889785 | $0.004752 | $0.003872 |
| Claude Code short | 43 | 75,249 | 2,055 | 6,498 | $0.1014465 | $0.002115 | $0.002367 |
| Claude Code revised | 48 | 78,417 | 2,055 | 6,578 | $0.1049345 | $0.002214 | $0.002194 |

- A separate [format check](../revision/diagnose.mjs) found one fenced code block with surrounding text on 19 failed standard Codex answers. Four blocks passed alone. The full replies still failed the function-only requirement. Neither shorter role had failures of this form.
- No JSON reply was changed by the delivery rule. Raw and delivered pass counts were identical.
- The 144 writing replies yielded 104 distinct request-answer pairs. Reviewers agreed on all four criteria for 97 of them.

## What stayed fixed

[The protocol](https://github.com/DattaDhebe/agent-prompt-engineer/commit/e0ee61554f9d10f5f5b82018322c9c76452117c4) pinned all setups and grading rules before inference. The two [language screens](../local/README.md) failed before any client answered the 32 cases. No selector ran in this study. Each setup used the same original requests and project guide, with the same automatic JSON processing. The role changes apply only inside the isolated study.

- Each agent used a standard role, a [short role](../common/role.mjs) and that same short role with one [conditional reminder](plan.json) on every task. No writing reminder was included. Each setup ran first, second and third once. Task and client order also rotated.
- We used Codex CLI 0.177.4 and Claude Code 2.1.351 with local Qwen3 4B Instruct pinned by digest, Ollama 0.40.22, default reasoning and matching tools within each comparison. Each block began with an empty cache, one model slot, 12,288 tokens of context and a metered warmup. Every request started with an empty client home. The two shorter Codex setups reused the path to it. Short → revised isolates the reminder from that path change.
- [Repairs](../local/code.json) required one function passing every executable check. [Object extraction and labels](../local/exact.json) required an exact typed object or case-sensitive label. [Writing](../local/writing.json) required all four criteria. We used a majority of three blinded AI reviews for each criterion. Identical answers to the same request shared votes. The reviewers can share biases.
- A [second meter](../revision/meter.mjs) checked reported Codex usage where available. Each call counts once. A failed client turn scores zero even if a reply was generated. A missing charge prevents a price comparison for that workload and disqualifies the client. First and eventual success coincide because there were no retries, tool fees or fallback calls.

### Cost and decision

No provider issued a bill. We applied illustrative prices per million tokens of $1 fresh input, $4 output, $0.10 cache reads and $1.25 writes. The second pricing view charges $1 for all input on the same recorded calls. The estimates exclude hardware, development, manual review and unrelated startup checks.

Divide total estimated cost including failed turns by the number of tasks, add one warmup per 200 future tasks and divide by the share of tasks that passed. Use mean warmup cost across rounds and actual warmup cost within each round. Zero passes leave cost per success undefined.

Standard → revised is the primary comparison. For each client, require at least 30% lower cost per success and no drop in first passes for every workload in every round and overall, at both prices. Any inconclusive result prevents adoption. Independent replication would still be needed before enabling the role.

## Reproduce the comparison

From a checkout with Node.js 22 or 24, verify the published grades, anonymous votes and usage offline.

```sh
node eval/agent/lean/run.mjs audit
node eval/agent/lean/report.mjs verify
node --test test/lean-results.test.mjs test/local-selection.test.mjs test/agent-results.test.mjs
```

For a fresh sample use a clean trusted checkout and [the same native clients and local model](../route/README.md#collect-a-new-sample). Set `APE_ROUTE_MODELS` to the local 4B model store and `APE_CLAUDE_BIN` to the Claude Code executable if needed. The mock checks packet layout without inference.

```sh
node eval/agent/lean/run.mjs mock
node eval/agent/lean/run.mjs collect
node eval/agent/lean/report.mjs blind
```

Give each of three reviewers only their assigned `lean-review-N.local.json` in `.agent-local/trials/`. Fill only the four binary `checks` digits in rubric order with 1 for pass and 0 for fail. Run `node eval/agent/lean/report.mjs score` for the local record and `node eval/agent/revision/diagnose.mjs --lean` for the separate code formatting check. Preserve any interrupted attempts. Keep all replies, logs and review forms private. Use the restricted code grader only for these synthetic exercises.
