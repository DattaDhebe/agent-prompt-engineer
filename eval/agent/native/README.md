# Does a reminder at the start of a task reduce cost?

**Keep the hook off.** Neither client met the 30% target in any workload across all four repeats. In the 40 matched sessions per setup where a reminder was selected, each client lost one correct result. The separate request audit also failed.

[Explore the results](https://dattadhebe.github.io/ape/agents/#native) · [Inspect the measurements](evidence.json) · [Check the original plan](plan.json)

## What changed across 256 sessions

Standard → Hook compares the same 16 projects, each run four times with and without a local reminder hook. All prices are illustrative USD estimates using measured local tokens. The main estimate discounts cached reads by 90%. “Full input” shows savings if all input tokens cost the same. First-pass and eventual success coincide because each session gets one attempt.

| Client | Passes / 64 | Accuracy | Total tokens | Spend | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Codex | 13 → 13 | 20.3% → 20.3% | 640,225 → 635,827 | $0.136523 → $0.169988 | $0.010502 → $0.013076 | -24.5% | 0.2% |
| Claude Code | 20 → 23 | 31.3% → 35.9% | 344,364 → 338,066 | $0.215990 → $0.215877 | $0.010799 → $0.009386 | 13.1% | 14.5% |

- **Codex** used 0.7% fewer tokens. Its first calls took 338,852 → 340,096 input tokens in total, but the fresh portion jumped from 24,932 to 57,812. This explains most of the extra cost at discounted rates. A reminder in the initial developer instructions can reduce reuse of the rest of the prefix. The measurement does not isolate that mechanism.
- **Claude Code** used 1.8% fewer tokens and total spend barely changed. All three additional passes came from one document classification project in repeats 1, 2 and 4. The standard setup never passed a classification task, so the savings percentage for classification is undefined.

In the next table, spend on failures includes all calls in failed sessions. Spend after initial calls includes follow-ups in both successful and failed sessions. These columns overlap. There were no cache writes, missing charges, client exits or call limits. Failed attempts consumed more than half the estimated spend in every setup.

| Client | Setup | Model calls | Fresh input | Cache reads | Output | Spend on failures | Spend after initial calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Codex | Standard | 116 | 30,268 | 598,352 | 11,605 | $0.075349 (55.2%) | $0.064991 (47.6%) |
| Codex | Hook | 114 | 63,073 | 560,026 | 12,728 | $0.091428 (53.8%) | $0.068767 (40.5%) |
| Claude Code | Standard | 152 | 136,496 | 192,815 | 15,053 | $0.135195 (62.6%) | $0.074476 (34.5%) |
| Claude Code | Hook | 148 | 137,677 | 185,476 | 14,913 | $0.124267 (57.6%) | $0.072347 (33.5%) |

## Did the reminders help where they appeared?

The selector matched 10 projects per repeat, including all six non-code projects that required a document. The table groups **both** setups by the selector’s decision on the same request. Fallback means the hook added nothing. Variation and cache history can change results even on these requests.

| Client | When the hook would add text | Passes | Cost per pass |
| --- | --- | --- | --- |
| Codex | Selected | 12/40 → 11/40 | $0.007820 → $0.010910 |
| Codex | Fallback | 1/24 → 2/24 | $0.042687 → $0.024990 |
| Claude Code | Selected | 16/40 → 15/40 | $0.009276 → $0.009898 |
| Claude Code | Fallback | 4/24 → 8/24 | $0.016893 → $0.008425 |

Claude Code passed 12 repairs per setup. That tie hides a change in which repairs passed. One project with a reminder went from four passes to zero. A different project with no reminder went from zero to four. Codex gained one repair on a fallback, lost a repair in the first repeat and lost its only correct writing response in the fourth. These results give no reliable basis for attributing savings to the reminders.

On the 24 non-code attempts per setup requiring a document, successful lookups fell from two to zero in Codex and stayed at 20 in Claude Code. The agents requested just two checks across all 256 sessions. Both occurred in the same Codex repair with the hook, one before the edit and one after. The external grader tested all saved repairs independently.

## Results by workload

Each pair of repeat counts compares four projects. Negative savings mean higher cost per correct task. A dash marks a missing subset or an undefined cost or savings figure. When either setup has no successes, the savings comparison is inconclusive. Codex repair results also varied across repeats. All 16 distinct writing responses received unanimous grades on all four criteria.

### Codex

| Workload | Reminders / 16 | Passes / 16 | First passes by repeat / 4 | Calls | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 12 | 12 → 13 | 4 → 3, 3 → 3, 2 → 4, 3 → 3 | 64 → 66 | $0.006638 → $0.007379 | -11.2% | 2.8% |
| Extraction | 8 | 0 → 0 | 0 → 0, 0 → 0, 0 → 0, 0 → 0 | 16 → 16 | — → — | — | — |
| Classification | 8 | 0 → 0 | 0 → 0, 0 → 0, 0 → 0, 0 → 0 | 16 → 16 | — → — | — | — |
| Writing | 12 | 1 → 0 | 0 → 0, 0 → 0, 0 → 0, 1 → 0 | 20 → 16 | $0.018788 → — | — | — |

| Workload | Self-contained | Needs a file | Savings by repeat | Full input by repeat |
| --- | --- | --- | --- | --- |
| Code | — | 12/16 → 13/16 | -48.4% / -13.6% / 41.1% / -41.5% | -34.8% / -0.7% / 49.3% / -18.0% |
| Extraction | 0/8 → 0/8 | 0/8 → 0/8 | — / — / — / — | — / — / — / — |
| Classification | 0/8 → 0/8 | 0/8 → 0/8 | — / — / — / — | — / — / — / — |
| Writing | 0/8 → 0/8 | 1/8 → 0/8 | — / — / — / — | — / — / — / — |

### Claude Code

| Workload | Reminders / 16 | Passes / 16 | First passes by repeat / 4 | Calls | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 12 | 12 → 12 | 3 → 3, 3 → 3, 3 → 3, 3 → 3 | 64 → 60 | $0.007009 → $0.006737 | 3.9% | 6.2% |
| Extraction | 8 | 4 → 4 | 1 → 1, 1 → 1, 1 → 1, 1 → 1 | 32 → 32 | $0.012725 → $0.013428 | -5.5% | -4.1% |
| Classification | 8 | 0 → 3 | 0 → 1, 0 → 1, 0 → 0, 0 → 1 | 32 → 32 | — → $0.014691 | — | — |
| Writing | 12 | 4 → 4 | 1 → 1, 1 → 1, 1 → 1, 1 → 1 | 24 → 24 | $0.009158 → $0.009311 | -1.7% | -1.8% |

| Workload | Self-contained | Needs a file | Savings by repeat | Full input by repeat |
| --- | --- | --- | --- | --- |
| Code | — | 12/16 → 12/16 | 3.9% / 3.9% / 3.9% / 3.9% | 6.2% / 6.2% / 6.2% / 6.2% |
| Extraction | 4/8 → 4/8 | 0/8 → 0/8 | -5.0% / -7.1% / -5.0% / -5.0% | -3.7% / -5.2% / -3.7% / -3.7% |
| Classification | 0/8 → 0/8 | 0/8 → 3/8 | — / — / — / — | — / — / — / — |
| Writing | 0/8 → 0/8 | 4/8 → 4/8 | -1.7% / -1.7% / -1.7% / -1.7% | -1.7% / -1.7% / -1.7% / -1.8% |

## Can the hook recognize a routine request?

The separate [selection audit](audit.mjs) tested 96 held-out requests before the model runs. Correct selection required both the right workload and the right choice between inline facts and a file. Every workload needed at least six correct selections and the entire audit allowed zero wrong ones.

| Intended task | Correct reminder | No reminder | Wrong reminder |
| --- | --- | --- | --- |
| Code repair | 4 | 8 | 0 |
| Extraction | 10 | 2 | 0 |
| Classification | 7 | 5 | 0 |
| Writing | 8 | 4 | 0 |
| Controls | 0 | 47 | 1 |

The hook recognized only four repairs and treated sample input in an editing request as a live task. Either failure blocks release. The plan called for completing the isolated trials even if this audit failed. None of the 16 measured projects triggered a wrong reminder. Both inline extraction and both inline classification projects fell back in every repeat.

## How the hook works

The [local script](../../../profiles/task-hook.mjs) receives a native `UserPromptSubmit` event. It chooses one of seven fixed messages for a recognized request. Repair has one message. Extraction, classification and writing each have a self-contained version and a version that asks the agent to consult a named document. No request text, filename or record is inserted into the reminder. The script makes no model calls, reads no project files and stores no user data. It returns no message on a miss. Neither setup changes the original request, the answer, the client's default role or existing project guidance.

[Both clients](fixture.mjs) ran the same pinned script in disposable projects. The Codex fixture modeled prior approval of this one definition in a fresh client home. It checked the command, source, script digest and native review status. No user settings changed. Normal interactive trust and setup were outside the comparison. See the [separate activation check](../cue/README.md) for the earlier file-only hook, including its unreviewed control. The two experiments have different scripts, tasks and decision criteria.

On every model call the [transport](transport.mjs) checked the expected fixed text in the native packet and the local provider request. Codex placed it after the user's message. To use the local Qwen template the adapter moved only the byte-matched developer reminder to the end of the initial trusted instructions. It kept project and user data in user messages. Claude Code retained its native reminder placement. A silent fallback proves the absence of the extra text but cannot distinguish an intentional abstention from a silent hook failure.

## Method

The [plan and input hashes](https://github.com/DattaDhebe/ape/blob/68a454aa722ed14ab79dad2c264f494e1c61bab2/eval/agent/native/plan.json) were published before the audit or inference. No development prompt was part of the 16 measured projects. Codex CLI 0.177.4 and Claude Code 2.1.351 used the same local Qwen3 4B Instruct model on Ollama 0.40.22. Both setups requested temperature zero. Repeated outputs can still vary.

- Each project had a fresh Git repository and client home at the same path within the collection. Both arms used the same files, project rule, reasoning settings and five local tools. Two scripted sessions per setup and client checked matching initial inputs and a save, failed test, repair and successful test before measurement.
- Each block of 16 sessions started a fresh server with a cold cache and one warm slot. Project order was matched, client and setup order alternated and each workload started cold once. Cache history can diverge after the first reminder or tool call. The full input column reprices the same calls without the read discount.
- Each session counted as one attempt with at most eight calls, a 16,384-token context and up to 2,048 generated tokens per call. Internal tool turns and repairs count toward the attempt. There were no external retries, so eventual and first-pass accuracy are equal. All failures and fallbacks count. A missing charge invalidates affected price estimates.
- A repair must save an executable change passing two public and eight hidden tests. Extraction requires matching JSON keys, values and types. Classification requires the exact label. Three independent AI reviewers judged each distinct writing response without knowing the setup. Each of the four criteria required a majority. Half of each non-code workload also required a successful nonempty read or search. The public ledger cannot establish which file was read.
- Illustrative USD rates per million tokens are $1 for fresh input, $0.10 for cached reads, $1.25 for cache writes and $4 for output. Setup is counted once across 200 uses. Local setup, tools and the hook have zero separate provider fee. Every metered model call counts once, including reminder text and tool continuations. The estimates exclude hardware, latency and grading. They do not measure a hosted bill.

Cost per success divides all attempt costs by correct tasks. Savings equal one minus the hook's cost per success divided by the standard cost per success. Zero successes leave cost per success undefined. A workload must save at least 30% without losing first passes in the aggregate or any repeat at either price. The stretch target is 50%. Losses on either source subset, incorrect selections or a repeat with no activation also prevent qualification. The separate intent audit can veto deployment regardless of task results.

## Reproduction

From the repository root, audit the inputs and replay the public comparison without installing clients or a model.

```sh
node eval/agent/native/run.mjs audit
node eval/agent/native/evidence.mjs verify
```

For independent trials, use a trusted checkout with Node.js 24, Git, the exact clients and the local model digest in [plan.json](plan.json). Review the disposable [hook configuration](fixture.mjs) first. The mock uses real clients with scripted local responses. Collection repeats the preflight, preserves complete blocks and stops if it encounters a partial block.

```sh
node eval/agent/native/run.mjs mock
node eval/agent/native/run.mjs collect
node eval/agent/native/evidence.mjs blind
```

Give each independent reviewer one `native-review-N.local.json` in `.agent-local/trials/`. Change only `checks`, using four digits in rubric order, 1 for pass and 0 for fail. Run `node eval/agent/native/evidence.mjs replicate` to save a private `native-replication.local.json`. Keep that directory private. The [public results](evidence.json) allow recomputing totals and comparisons. Independent regrading requires the original private responses.
