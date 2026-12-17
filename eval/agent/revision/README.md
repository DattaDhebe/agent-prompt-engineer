# Do short instructions improve when they use earlier scores?

[Compare three setups or enter your own scores](https://dattadhebe.github.io/agent-prompt-engineer/agents/#revision) · [Frozen plan](plan.json) · [All 576 grades and token counts](results.json)

**Keep the standard role.** The revised setup improved extraction and classification in both clients. Codex lost one writing pass overall. Claude Code lost one repair in the second round. Neither client passed every requirement.

We tested whether two fixed reminders could address earlier losses without running a classifier on each request. **Most of the improvement already appeared with the short role.** The revision itself raised Codex repairs from 5 to 8 but reduced writing from 10 to 8. In Claude Code it lost two extractions and three writing passes. The reminders applied to every request, so we cannot use the best result from each row as a deployable setup.

## Standard → revised instructions

Each workload has eight distinct requests, each run three times per setup. Round entries show first passes out of eight. Costs are estimated USD per success with discounted cache reads. Full price revalues those same calls with no cache discount. The final column requires the accuracy and cost checks in each round and overall at both prices.

| Client and workload | Rounds 1, 2, 3 | Passes / 24 | Cost per success | Savings | Full price | Passes checks |
| --- | --- | --- | --- | ---: | ---: | --- |
| Codex · repair | 0→2, 0→3, 0→3 | 0→8 | Undefined → $0.002164 | Undefined | Undefined | No |
| Codex · extraction | 3→6, 3→6, 3→6 | 9→18 | $0.006240 → $0.000591 | 90.5% | 80.9% | Yes |
| Codex · classification | 2→4, 2→4, 2→4 | 6→12 | $0.008929 → $0.000589 | 93.4% | 81.8% | Yes |
| Codex · writing | 3→2, 3→3, 3→3 | 9→8 | $0.006357 → $0.001646 | 74.1% | 55.2% | No |
| Claude Code · repair | 2→3, 3→2, 3→3 | 8→8 | $0.006393 → $0.003877 | 39.4% | 39.0% | No |
| Claude Code · extraction | 5→7, 5→8, 6→7 | 16→22 | $0.002705 → $0.001036 | 61.7% | 61.3% | Yes |
| Claude Code · classification | 3→4, 3→4, 3→4 | 9→12 | $0.004500 → $0.001604 | 64.4% | 63.9% | Yes |
| Claude Code · writing | 2→3, 3→3, 3→3 | 8→9 | $0.005688 → $0.002754 | 51.6% | 51.2% | Yes |

Codex had no correct standard repairs. Claude Code repairs saved only 9.0% in round two with discounted reads. These comparisons are inconclusive. Classification doubled the Codex pass count, yet half the answers still failed. Passing the relative checks gives no assurance of high absolute accuracy.

## What did the feedback itself change?

The short setup controls for the shared instructions and stable Codex path. Positive cost changes below mean a more expensive success with the revision. These are diagnostics. Switch the [demo](https://dattadhebe.github.io/agent-prompt-engineer/agents/#revision) to **Short → Revised** for every round, or **Standard → Short** to exclude feedback.

| Client and workload | Standard → short → revised passes / 24 | Short → revised cost change, discounted | Full price |
| --- | --- | ---: | ---: |
| Codex · repair | 0 → 5 → 8 | −42.6% | −37.5% |
| Codex · extraction | 9 → 18 → 18 | +1.7% | +3.4% |
| Codex · classification | 6 → 12 → 12 | +2.5% | +3.6% |
| Codex · writing | 9 → 10 → 8 | +29.5% | +29.7% |
| Claude Code · repair | 8 → 8 → 8 | +3.3% | +3.2% |
| Claude Code · extraction | 16 → 24 → 22 | +13.5% | +13.4% |
| Claude Code · classification | 9 → 12 → 12 | +4.7% | +4.6% |
| Claude Code · writing | 8 → 12 → 9 | +39.1% | +39.0% |

## Attempts and usage

All 576 attempts and 18 warmups returned usage. The two Codex meters agreed on all 297 calls. Each row below covers 96 tasks, including failures. We report the three warmups separately. There were no cache writes. The final column shows the estimated cost per successful task including amortized setup. Pooled numbers describe this particular task mix and cannot qualify a client.

| Client and role | Raw → delivered passes | Fresh input | Reads | Output | Task cost | Warmups | Cost per pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex standard | 24→24 | 167,824 | 351,844 | 10,478 | $0.2449204 | $0.016001 | $0.010312 |
| Codex short | 45→45 | 9,620 | 176,391 | 5,188 | $0.0480111 | $0.005572 | $0.001087 |
| Codex revised | 46→46 | 9,620 | 183,079 | 4,831 | $0.0472519 | $0.005781 | $0.001047 |
| Claude Code standard | 39→41 | 157,924 | 2,069 | 5,382 | $0.1796589 | $0.004761 | $0.004401 |
| Claude Code short | 56→56 | 73,540 | 2,069 | 4,999 | $0.0937429 | $0.002124 | $0.001680 |
| Claude Code revised | 51→51 | 76,996 | 2,069 | 5,072 | $0.0974909 | $0.002232 | $0.001919 |

### What counted as correct

- [Repairs](../general/code.json) required a single function passing the executable checks. In a separate [diagnostic](diagnose.mjs), 18 standard Codex failures had a single fenced block plus surrounding text. Twelve blocks passed alone. All 18 original replies still failed. The short role had one such failure and the revised role had none. This finding concerns output format and cannot establish a repair saving.
- [Extraction and classification](../general/exact.json) required an exact object or case-sensitive label. The same automatic JSON rule was available to all setups. It removed a fence on two standard Claude Code replies, both of which then passed.
- [Writing](../general/writing.json) required four criteria, each by a majority of three blinded AI reviewers. The 144 replies gave 135 distinct request-answer pairs. Reviewers agreed on all four criteria for 131 pairs. Identical responses to the same request shared votes. Reviewers may share biases.

## How a pass count changed the role

The [local rule](../../../profiles/revision.mjs) reads first-pass counts from earlier, completed comparisons of the standard and short roles. It considers code and writing separately. Each pair needs at least 12 attempts per setup. If the short version scored zero or lost passes overall, a fixed reminder for that task type is added to the shared short role. The rule makes no model call and inserts no example text.

| Earlier trial | Repair passes | Writing passes | Reminders added |
| --- | --- | --- | --- |
| [Codex](../route/README.md) | 0→0 of 18 | 7→6 of 18 | Return the requested function alone. Recheck the writing requirements. |
| [Claude Code](../confirm/README.md) | 9→14 of 24 | 12→9 of 24 | Recheck the writing requirements. |

The earlier trials informed development. Their scores are separate from this test. Every revised turn for a client gets the same [frozen wording](plan.json), including requests for extraction and classification. This lets us measure whether reminders for one task affect another. The [score preview](https://dattadhebe.github.io/agent-prompt-engineer/agents/#revision) can suggest different reminders from your own counts. It never estimates performance on your data.

## What stayed fixed

The [protocol commit](https://github.com/DattaDhebe/agent-prompt-engineer/commit/c9d8a5308fe714435921c6ef1fc67b519aedee2a) pinned the three setups and the scoring code before collection. We used the 32 ungraded requests from the [language study](../general/README.md) that stopped before any agent calls. These cases were held out of the feedback rule. No answers were reused.

- Each client ran its standard role, the previous [short role](../common/role.mjs) and the revised role on the same 32 tasks in three rotated orders. The three setups each ran first, second and third once per client.
- Both clients used local Qwen3 4B Instruct, pinned by digest, on Ollama 0.40.22. We matched Codex CLI 0.177.4 or Claude Code 2.1.351, reasoning defaults, tool definitions, original request, project guide and the automatic JSON delivery rule within a comparison.
- Each block started with an empty cache, one model slot, a 12,288-token context and a metered warmup. Each request ran in a fresh read-only session. Both shorter Codex setups reused a path to an empty client home. Only short → revised isolates the effect of the reminder for Codex.
- The [loopback meter](meter.mjs) reads the final Codex response usage independently and checks it against the client when both are available. It never adds the same charge twice. Client exits are failures even if the model completed a reply. Unknown usage disqualifies the client and withholds prices for the affected workload and pairing across all repeats.

### Costs and decision

These local runs produced no provider bill. The illustrative USD rates per million tokens are $1 fresh input, $0.10 reads, $1.25 writes and $4 output. The full-price calculation revalues the same observations with all input at $1. There were no paid tools, retries or fallback calls. First and eventual passes coincide. Earlier experiments, preflight probes, development, reviewer time and machine costs are outside the token estimate.

For each comparison, divide the total cost of all task attempts by the number of attempts, add one warmup per 200 requests, then divide by the share of attempts that passed. Use mean setup across rounds and the actual setup within each round. Zero passes leave cost per success undefined.

Only the standard → revised comparison decides qualification. Require 30% lower estimated cost per success and no first-pass losses in aggregate counts for each workload, both overall and in each repeat, at both prices. All four workloads must qualify for a client. Even then, an independent replication is required before adoption.

## Verify the report

With Node.js 22 or 24, run from the repository root. The checks recompute results from published usage, grades and anonymous votes. Independently regrading the private answers requires a fresh run.

```sh
node eval/agent/revision/run.mjs audit
node eval/agent/revision/report.mjs verify
node --test test/revision*.test.mjs test/agent-results.test.mjs
```

For a fresh sample, use a clean trusted checkout with [the native clients and 4B model](../route/README.md#collect-a-new-sample). Set `APE_ROUTE_MODELS` to the 4B model store and `APE_CLAUDE_BIN` to the Claude Code executable if needed. No 7B model is needed. The mock confirms the native layout without inference. The probe makes six unrelated local calls outside the trial.

```sh
node eval/agent/revision/run.mjs mock
node eval/agent/revision/run.mjs probe
node eval/agent/revision/run.mjs collect
node eval/agent/revision/report.mjs blind
```

Give each of three reviewers only their assigned `revision-review-N.local.json` in `.agent-local/trials/`. Fill only the four binary `checks` digits in rubric order, using 1 for pass and 0 for fail. Run `node eval/agent/revision/report.mjs score` for the local record. Run `node eval/agent/revision/diagnose.mjs` to check whether a failed response contained a correct code block. Preserve interrupted blocks. Keep all replies, logs and forms private. The restricted code grader is for synthetic exercises only. Untrusted code requires an external sandbox.
