# A shorter role with project tools

**Keep the standard role.** A shorter instruction set reduced the first input in both coding clients, but had different effects on accuracy. In the paired tables, Codex improved from 28 to 41 first passes out of 72. Claude Code went from 35 to 34. Both clients had incomplete usage records on code repairs. Neither qualifies for the 30% target.

[Explore by workload and repeat](https://dattadhebe.github.io/ape/agents/#desk) · [Frozen role](../../../profiles/desk.md) · [Compare your own runs](https://dattadhebe.github.io/ape/compare/)

## What changed for the user

Each row shows standard → short on local Qwen3 4B Instruct. There were 18 attempts per setup per row. Each repeat had six tasks. All numbers below are descriptive because the interrupted blocks broke the matched cache conditions.

| Client | Workload | First passes | Passes by repeat | Estimated USD per success | Savings | Full-rate savings |
| --- | --- | ---: | --- | ---: | ---: | ---: |
| Codex | Code fixes | 9 → 9 | 3→3, 3→3, 3→3 | 0.013572 → unknown | — | — |
| Codex | Extraction | 6 → 13 | 2→4, 2→4, 2→5 | 0.007170 → 0.002978 | 58.5% | 73.1% |
| Codex | Classification | 3 → 6 | 1→2, 1→2, 1→2 | 0.015337 → 0.005933 | 61.3% | 79.7% |
| Codex | Writing | 10 → 13 | 3→4, 3→5, 4→4 | 0.003808 → 0.002608 | 31.5% | 62.1% |
| Claude Code | Code fixes | 7 → 10 | 2→4, 2→3, 3→3 | 0.014440 → unknown | — | — |
| Claude Code | Extraction | 10 → 7 | 4→3, 3→2, 3→2 | 0.003954 → 0.004353 | −10.1% | −51.4% |
| Claude Code | Classification | 6 → 4 | 2→1, 2→1, 2→2 | 0.006507 → 0.005849 | 10.1% | 11.5% |
| Claude Code | Writing | 12 → 13 | 4→5, 4→3, 4→5 | 0.003194 → 0.001807 | 43.4% | 28.8% |

The first savings column discounts cached reads. The last column prices the same usage at full input rates. A dash means the short role has an unknown charge in that workload. Even with all usage available for writing, Codex saved only 11.4% in its third repeat and Claude Code lost a first pass in its second. Strong pooled estimates can hide a weak repeat.

### Did the model have to consult a file?

Each setup had 12 self-contained and six file-dependent attempts per non-code workload. All 18 repairs required a file.

| Client | Workload | Facts in the request | Requires a project file |
| --- | --- | ---: | ---: |
| Codex | Code fixes | — | 9 → 9 |
| Codex | Extraction | 6 → 11 | 0 → 2 |
| Codex | Classification | 3 → 6 | 0 → 0 |
| Codex | Writing | 10 → 10 | 0 → 3 |
| Claude Code | Code fixes | — | 7 → 10 |
| Claude Code | Extraction | 10 → 6 | 0 → 1 |
| Claude Code | Classification | 3 → 3 | 3 → 1 |
| Claude Code | Writing | 12 → 10 | 0 → 3 |

The file split changes how to interpret writing. Claude Code gained three passes when it needed a project file but lost two when the facts were already in the request. A blanket change would expose both kinds of requests to the same instructions.

### Input and verification

Every initial call was metered. Average first input, including cache reads, fell from **5,282 to 1,854 tokens** in Codex and **2,032 to 1,069** in Claude Code. Later calls added work. Codex went from 136 to 149 measured calls plus two unknown charges. Claude Code went from 133 to 160 measured calls plus two unknown charges.

The clients invoked the public check tool five times across four short-role sessions with tool records and never in the standard sessions with records. The independent grader checked saved code separately. Two sessions reached the eight-call limit. One had already saved a passing edit, but the frozen criteria required completion. Three blinded AI reviewers scored 55 distinct writing responses across all records.

## Interruptions and costs

The [paired tables](evidence.json) contain 288 started requests, including four incomplete repairs. They account for 578 metered calls and four additional calls with unverifiable charges. The known portion cost an estimated $0.8230713 at the discounted rates. The full cost is unknown.

1. **Claude Code, standard, repeat 1.** The original run stopped after 20 completed tasks and one unfinished task. Twelve of the 20 passed. The [separate record](partial.json) preserves all 37 known calls, including two calls from the interrupted task. They cost $0.0634164 discounted or $0.095730 at full input rates, plus one unknown charge. The paired tables use the [separately declared replacement](https://github.com/DattaDhebe/ape/blob/32c8ab8b854aa5aca16e486732479425fc2fa523/eval/agent/desk/supplement.json) for this entire 24-task block.
2. **Both clients, short, repeats 2 and 3.** The usage check stopped each client on the same repair, `desk-code-06`. The [remaining-task protocol](https://github.com/DattaDhebe/ape/blob/95f55ef75b16c0d01ed5dcefd0a7cb8304a71cae/eval/agent/desk/finish.json) kept those attempts as failures and preserved their known calls. It started only unseen tasks after each stop, in a fresh cache. No tool history or grade was invented for unfinished tasks.
3. **Across both records**, 309 requests started and 615 charges were measured. The known portion was $0.8864877 discounted plus five unknown charges. The original baseline prefix is counted once here and excluded from the 288 paired attempts. The exact cause of the missing counters is unresolved.

The [verifier](account.mjs) withholds cost per pass and savings where a charge is missing. Any affected repeat and its pooled client results are inconclusive. Neither a shorter initial input nor a favorable subset establishes the end-to-end goal.

## Can missing charges change the decision?

For one repeat, the recorded spending already rules out the goal. Codex passed three of six repairs in both setups in repeat 2. At discounted rates, the original six requests cost $0.0373436. A 30% reduction at equal accuracy requires short-role spending at or below $0.02614052. The known portion alone cost $0.0263389.

That gives a **29.47% upper bound** on possible savings for these recorded outcomes. Any positive missing charge lowers that ceiling. The [calculation](bounds.mjs) cannot recover the actual cost, establish a benefit or predict a new matched run. It leaves the original estimates undefined. Run `node eval/agent/desk/probe.mjs bounds` offline to recompute these limits from the public evidence.

### Reproducing a missing usage record

In a separate diagnostic, we replayed the problematic synthetic repair once per client at each output setting with the same short role and a fresh local server. We recorded only event categories and counters. These replays are outside the study and never replace or reprice an original request.

| Output allowance | Codex output tokens on call three | Claude Code output tokens on call three |
| --- | ---: | ---: |
| Original, 768 | 718 | 586 |
| Stress, 128 on call three only | Unknown | Unknown |
| Higher, 2,048 | 1,734 | 583 |

With the deliberately low limit both clients received HTTP 200, followed by a provider error about invalid tool argument JSON. The Codex stream ended in `response.failed` with no usage. The Claude Code stream had a provisional start count followed by an error and no final usage. This reproduces one possible failure mode. The earlier runs did not retain the error category, so their exact cause remains unresolved.

With the pinned prerequisites below, `node eval/agent/desk/probe.mjs original`, `stress` or `higher` runs the corresponding two local diagnostic sessions. The stress mode stops after the third call. The results can vary. [The next study](../checked/) uses the higher allowance on every setup and keeps a fixed category for rejected streams.

## What the comparison isolates

In the [previous study](../sources/), providing a file reduced calls but hurt actual edits. This study keeps the files in the project and changes only the native role. Every task starts in a new local project with the same Git revision, existing project guidance, original request and five tools. Neither setup runs APE’s installer or automatically attaches files.

- **Standard** uses the native client’s default instructions.
- **Short** loads [one fixed role](../../../profiles/desk.md) in a temporary client home. It asks the model to use supplied facts directly, read relevant files for project questions and edit and check code for requested fixes. It preserves the project guidance and user text. It never interpolates a user request, a tool result or a project file into the role.

This is an isolated test of native role replacement. A shorter role changes the client’s built-in guidance, so results can reflect different behavior as well as lower input cost. The experiment cannot establish that these instructions preserve every behavior of a general-purpose coding agent. The public installer leaves native roles unchanged.

The [plan](https://github.com/DattaDhebe/ape/blob/aebd14d28795d867f2bc4589e4dde26216874709/eval/agent/desk/plan.json) fixed the prompts, task order, model, client versions, tool hashes, scoring and prices before collection. Each client ran 24 projects three times per setup. Each 24-task block used a new local Ollama process, an empty cache and one warm slot. The task order matched within pairs and rotated between repeats. Tool use and cache hits can diverge after a task starts.

The local transport checks the expected role, existing guidance, original request, reasoning settings and tool inventory. The Codex adapter maps tool names and initial trusted instructions to the format the pinned local model accepts. A [restricted MCP server](../workspace/tools.mjs) supports file listing, literal search, reading, replacing one eligible JavaScript file and running its public tests. The model has no shell, network tool or access to personal settings.

## Scoring and cost

A session counts as one first attempt. It can use up to eight model calls, including internal retries. Exits and limits fail. No second user attempt is made, so first and eventual success counts are equal.

- Six [code requests](code.json) require an edit on disk. The independent grader tests the saved function against two public and eight hidden cases. Merely presenting a fix in chat earns no credit.
- Each other workload has four self-contained requests and two that require reading a project file. The latter also require a nonempty successful file read or matching search. The tool ledger records operations and byte counts, so it cannot confirm which file an agent read.
- [Extraction and classification](exact.json) require typed JSON matches and case-sensitive labels. [Writing](writing.json) requires majority approval on all four criteria from three blinded AI reviewers. Identical responses to the same request share votes.

The [meter](../workspace/meter.mjs) charges each model call once, including unsuccessful turns. Tool output and role text count as model input. Local tools and setup have no separate provider charge. The plan assumes 200 uses and no optimizer inference. Estimates exclude hardware and grading.

The discounted price is $1 for fresh input, $0.10 for cache reads, $1.25 for cache writes and $4 for output per million tokens. The full-price comparison charges $1 for every input token. Both use the same measured calls. Cost per success divides all attempt costs by successful tasks. It is undefined when no tasks pass.

The target requires 30% lower cost per success and no first-pass accuracy loss for every workload, overall and in each repeat, at both prices. The stretch goal is 50%. A first-pass loss on either the self-contained or file-dependent subset also vetoes that workload. The study has six distinct tasks per workload and one local model. Repeats help reveal variation but cannot demonstrate results on other projects or hosted agents.

## Verify or repeat

From a checkout with Node.js 22 or 24, check the [public measurements](evidence.json) offline. These commands recalculate the decisions, costs and totals. Regrading the original answers independently would require the private outputs.

```sh
node eval/agent/desk/run.mjs audit
node eval/agent/desk/evidence.mjs verify
node --test test/desk-*.test.mjs
```

For new trials, use a separate evaluation checkout with Git, Codex CLI 0.177.4, Claude Code 2.1.351 and Ollama 0.40.22. Set `OLLAMA_MODELS` to a local store containing the exact `qwen3:4b-instruct` digest in [plan.json](plan.json). Set `APE_CLAUDE_BIN` for an alternate client path if needed. Review the [client](client.mjs), [tools](../workspace/tools.mjs) and [grader](../code-grade.mjs) before running. These are for trusted synthetic examples only.

```sh
node eval/agent/desk/run.mjs mock
node eval/agent/desk/run.mjs collect
node eval/agent/desk/evidence.mjs replicate-blind
```

The mock checks native instructions, tool calls and continuation without inference. Collection resumes only between completed blocks and refuses to overwrite partial runs. Keep `.agent-local/trials/` private. Three independent reviewers each fill one `replication-review-N.local.json` form. Change only `checks` to four digits in rubric order, 1 for pass and 0 for fail. Run `node eval/agent/desk/evidence.mjs replicate-record` after a complete replication. It writes a private `replication.local.json` with the original plan’s results. The supplemental scripts and the `blind` and `record` commands are specific to the archived interruptions. Never publish private prompts, responses, tool arguments, reviews or logs.
