# Cost per successful task

[Compare the results](https://dattadhebe.github.io/ape/agents/) from 4,797 recorded single-turn replies, plus three attempted requests with missing usage, 288 grouped and individual task evaluations and 216 evaluations of tasks over pasted records. Codex CLI and Claude Code used local Ollama models. Each prompt comparison holds the model fixed. These measurements cannot predict the bill or accuracy of a hosted model.

[Compare other agent optimizers](comparisons.md) by price per solved task, accuracy and the volume needed to recover prompt tuning costs.

## Measuring automatic reminders in both clients

In [256 local sessions](native/README.md), the project hook left Codex at 13 first passes out of 64 and raised Claude Code from 20 to 23. With discounted cache reads, estimated cost per pass rose 24.5% in Codex and fell 13.1% in Claude Code. Each client lost a pass on the matched requests where the hook added a reminder. The separate audit missed eight of 12 repair requests and triggered once on sample input. The hook stays off. [Compare the four repeats and the cost of failures](https://dattadhebe.github.io/ape/agents/#native).

## Checking a file reminder in both native clients

In [144 fresh sessions](cue/README.md), Codex and Claude Code each delivered a project hook’s fixed reminder on 19 of 32 intended requests and one of 40 controls. The hook missed five of eight writing requests. It stays disabled. A local server checked the initial messages without generating replies. This is an activation check only. [See the follow-up under Guide selection](https://dattadhebe.github.io/ape/agents/#steady).

## Holding the project path and sampling settings steady

In [384 sessions](steady/README.md) on 24 projects, first passes rose from 25 to 35 of 96 in Codex and from 39 to 40 in Claude Code. At discounted cache rates the estimated cost per correct task fell 31.8% and 14.5% respectively. Only Claude Code repairs cleared the 30% workload threshold in every repeat at both rates. Claude Code lost four writing passes. Both clients used a writing guide on one extraction project. No guide activated on any of the nine non-code projects that needed a file. [Compare the four repeats](https://dattadhebe.github.io/ape/agents/#steady). Both experimental changes stay off.

## Supplying an explicitly named document

The [initial preflight](named/README.md) selected no eligible documents and stopped before inference. In the [independent follow-up](linked/README.md), one of six document requests triggered delivery. Five of six deliveries still included a successful tool lookup. The task failed across both clients and all three setups.

[Compare 288 attempts](https://dattadhebe.github.io/ape/agents/#linked), including one interrupted attempt and 207 sessions under a [separate supplemental protocol](linked/SUPPLEMENT.md). Two unverified charges prevent primary savings estimates. The shorter role alone lowered estimated cost per success in Codex by 57.2% on this mix but missed the classification and repeat checks. Claude Code lost two correct results with the shorter role alone. Both changes stay out of setup.

## Selecting a guide for the current request

In [288 new sessions](guided/README.md), selecting one of four compact roles raised first passes from 18 to 24 of 72 in Codex and from 23 to 26 in Claude Code. Estimated savings per correct task were 29.1% and 26.8% with discounted cache reads. Each client lost a correct repair in one repeat. The selector also switched on two of 40 controls that called for the default role. It stays disabled.

[Compare matched requests](https://dattadhebe.github.io/ape/agents/#guided). The only extra correct Codex classification came from a request that used the default role in both setups. For requests where the guide actually activated, both clients stayed at 3/12 correct classifications.

## Checking saved changes

In [288 new project sessions](checked/README.md), a shorter native role with checks on save raised first passes from 12 to 18 of 48 in Codex and from 10 to 14 in Claude Code. Both clients passed 9/12 repairs, up from 6/12. All three setups failed every classification task. Neither client met the target. All 667 model calls had usage records.

[Compare the three setups](https://dattadhebe.github.io/ape/agents/#checked). The short role alone had the most passes in each client. Of five sessions where the first save failed an automatic check, all five had another edit and only two passed full grading. Setup keeps the native role and original tool responses.

## Shorter agent instructions with project tools

In the [288-request comparison](desk/README.md), shortening the native role reduced the average initial input in both clients. Codex passed 41 of 72 tasks with the short role, up from 28. Claude Code passed 34, down from 35. Repeated metering failures on one repair left both cost comparisons inconclusive. [See missed charges and first passes separately](https://dattadhebe.github.io/ape/agents/#desk). The standard role stays in place.

## Real project tools and saved edits

The [workspace study](workspace/README.md) adds 192 sessions and 315 local model calls to the separate read-only tests. It compared the current coding installer with unchanged project rules. Neither client met the target. Codex saved four more changes across 12 repairs and passed one additional repair. Claude Code saved one more change and passed the same number. Both setups skipped file access in all 144 non-code sessions, and no agent ran the available check tool. [Inspect activity and spending by repeat](https://dattadhebe.github.io/ape/agents/#workspace).

**Would pointing to one matching file help?** In a [separate development check](locator/README.md), a local filename hint led to one additional correct extraction in Claude Code. Both clients lost a previously correct code repair. The hint remains disabled.

**What if the model gets the file itself?** In [192 new sessions](sources/README.md), a separate local adapter supplied one approved file as user data when it found a unique match. The model made fewer calls overall. Codex passed 7 of 12 repairs, down from 8. Claude Code passed 2, down from 9. On the other tasks, correct answers rose from 0 to 7 for Codex and 0 to 9 for Claude Code out of 36 each. Zero baseline successes leave savings undefined for those workloads. The installer leaves this experiment off. [Compare attachments, file reads and edits](https://dattadhebe.github.io/ape/agents/#sources).

## After a rejected answer

[Explore retries](https://dattadhebe.github.io/ape/agents/#retry) or [audit the measurements](retry/README.md). Two complete rounds and a separately planned third round cover 288 sequences and 670 task calls. The interrupted original round has another 53 known calls and an unknown total. Its results remain separate.

With a shorter retry role, Codex passed 20 of 72 tasks on the first attempt and 36 by the third, compared with 21 and 24 under the standard role. Claude Code passed 34 and 46, compared with 36 and 41. First calls used the same role in both setups. Three of 48 identical failed pairs recovered on a third try. Keep the standard role and let the user decide when to stop.

## One reminder for function-only repairs

[Compare all three roles](https://dattadhebe.github.io/ape/agents/#lean) or [reproduce the 576 attempts](lean/README.md). On 32 new tasks, adding just the repair reminder to a short role produced no extra correct repairs in either client. It changed classification scores in opposite directions.

| Client | Standard → short → revised passes / 96 | What happened compared with standard |
| --- | --- | --- |
| Codex | 49 → 49 → 46 | The revised setup lost four classifications and two writing passes. Repair savings were undefined with zero standard passes. |
| Claude Code | 49 → 43 → 48 | The revised setup held repair, extraction and classification counts and lost one writing pass. Only 3/24 repairs passed. |

Both clients kept 18/24 correct extractions under every setup. Against standard instructions, the revised setup cut estimated cost per correct extraction by 81.6% in Codex and 48.3% in Claude Code with discounted cache reads. Neither client qualified across all tasks. [Measure your own session](../../README.md#measure-your-own-tasks) using the standard roles.

## Learning from previous attempts

[Compare the standard, short and revised roles](https://dattadhebe.github.io/ape/agents/#revision) or [reproduce the 576-attempt study](revision/README.md). All setups used the same local Qwen3 4B Instruct model. The revision rule selected fixed reminders from earlier code and writing scores. It needed no model call and received no user text.

| Client | Standard → short → revised passes / 96 | Why the revised setup stays off |
| --- | --- | --- |
| Codex | 24 → 45 → 46 | Writing fell from 9 to 8 passes versus standard. Zero standard repair passes made savings undefined. |
| Claude Code | 41 → 56 → 51 | Repair accuracy fell in round two. The revision also lost two extractions and three writing passes against the short role. |

Against standard instructions, both clients cleared the 30% cost and first-pass checks on extraction and classification in every round at both prices. Claude Code also cleared them on writing. A role used across all four workloads has to pass all four.

## Choosing shorter instructions by task

[Try the offline selector](https://dattadhebe.github.io/ape/agents/#dispatch) or [inspect the 346 replies and two interrupted attempts](dispatch/README.md). On Qwen3 4B Instruct, the selector changed four of 32 requests. Claude Code passed 41/96 attempts in both setups. Estimated cost per success fell 4.8% with discounted reads. A single café ticket accounted for the three additional extraction passes, while writing lost one pass and unchanged repairs lost two. Codex completed one paired round. The full comparison is inconclusive.

A [learned selector](general/README.md) recognized 47 of 64 eligible requests on a separate panel, up from 26 with fixed rules. Both selected two unsupported requests. Additional safeguards missed six cases on the next panel, so the runner stopped before making any calls. The launcher keeps its standard role.

[Two further selectors](local/README.md) made nine and five wrong selections on different 128-request panels. Both failed on every task type before any model ran. Missing facts and contradictory requirements still looked like ordinary, answerable requests.

## Same-model savings and a separate model switch

[Compare 432 local attempts](route/README.md) or [try the price slider](https://dattadhebe.github.io/ape/agents/#route). On Qwen3 4B Instruct, Claude Code passed 36/72 attempts with both the standard and shorter role. Estimated cost per success fell by 41.8% to 54.2% across all four workloads at discounted cache prices. Only 3/18 repairs passed. Codex passed 26 → 31 of 72 attempts overall, but its writing score declined and no repairs passed. The launcher stays unchanged.

In a [separate 192-attempt follow-up](confirm/README.md), Claude Code improved on code repair and classification, held steady on extraction and lost three writing passes. [Inspect all three repeats](https://dattadhebe.github.io/ape/agents/#confirm). Estimated cost per successful writing task fell 28.0% with discounted reads and 29.6% with full-price input. The writing regression rules out the shorter role for general use.

## Project commands and repeated failures

[Try the memory and retry preview](https://dattadhebe.github.io/ape/agents/#work). Across [144 command attempts](work/README.md), Codex improved from 0 to 4 exact command-only answers in 36 attempts. Claude Code improved from 0 to 1. Both baseline costs per success are undefined. Neither result supports a savings claim.

A separate diagnostic recognized 8 of 20 stalls with no false alarms on 28 controls. Claude Code received the warning on its third repeated failure in a scripted native session. The isolated Codex session rejected the commands before execution. Both helpers remain experimental.

## Automatic task checks

[Try the local selector](https://dattadhebe.github.io/ape/agents/#checks) and compare [275 recorded replies and an interrupted call](checks/README.md). Both clients used a shorter role in the experimental setup. A classifier added a fixed reminder on six of 24 tasks. Codex also used a stable path with a fresh empty home.

Codex passed 18 → 20 of 72 tasks. With discounted cache reads, estimated cost per correct extraction fell 88.9% and classification fell 83.4%. Repairs fell from 2/18 to 0/18 and writing fell from 8/18 to 3/18. Claude Code passed 12 → 16 of 48 tasks on two completed pairs. A failure in the other baseline left full cost unknown. Keep the standard role in both clients.

## One shared role

In [288 attempts](common/README.md), a short read-only role applied to every request. Codex improved from 20 to 23 first passes out of 72. Claude Code fell from 25 to 23. Estimated trial spending fell 18.7% and 47.8% respectively at the discounted cache rate. Neither client qualified across all four workloads. Claude Code repairs alone cleared the accuracy and cost checks with a 57.2% reduction per correct repair. Both clients lost classifications in round two, and Claude Code writing dropped from 5/18 to 2/18.

[Try your own prices](https://dattadhebe.github.io/ape/agents/#common) to include all failures and measured warmup costs in each 200-task projection. The same role applies to every workload. It stays disabled.

## Shorter agent instructions

We used the clients' own options to replace the built-in role on selected read-only requests. In [384 attempts](brief/README.md), only Codex code fixes cleared the checks. First passes rose from 5/24 to 12/24 and estimated cost per correct repair fell 62.5% with discounted reads. Claude Code repairs rose from 11/24 to 13/24 overall, with a loss in the first repeat. Writing fell from 5/24 to 3/24 in Claude Code. The regular launcher keeps its default role. [Try the experimental selector and compare all four workloads](https://dattadhebe.github.io/ape/agents/#brief).

In the [repair-only follow-up](solo/README.md), Codex passed 2/12 baseline tasks before the candidate warmup timed out. The comparison is inconclusive. A language check found two false selections. On a further 48 requests, a stricter rule reduced false selections from 10 to 2 but recognized only one of 16 valid repairs. Both rules remain disabled.

## Cache reuse across different requests

The [first study](prefix/README.md) started the server with an empty cache before each repeat. In 240 attempts, only **Codex extraction** passed the cost and accuracy checks at both prices, rising from 6 to 9 correct answers out of 15. Claude Code writing fell from three correct answers to one. Every other comparison lost a pass or had no successes in at least one repeat.

The [independent extraction study](recheck/README.md) added 192 attempts. Both setups again used the same automatic JSON formatter. Codex improved from 31/48 to 34/48, but estimated savings fell to 9.1% at full input prices. Claude Code dropped from 27/48 to 25/48. Neither cache change qualifies. [Compare the studies at different cache prices](https://dattadhebe.github.io/ape/agents/#recheck).

## JavaScript repair requests

We screened two reminders for users who supply a single function and want only the corrected function back. Each selector had to recognize at least one new task and leave every ambiguous or unrelated request unchanged.

| Selector | Clear requests recognized | Other requests changed | New tasks selected | Result |
| --- | ---: | ---: | ---: | --- |
| [First](repair/screen.json) | 6/24 | 0/36 | 0/10 | Reached no tasks |
| [Broader](function/screen.json) | 6/30 | 1/45 | 3/10 | Selected a request that relied on an earlier message |

Each screen used different requests. Neither advanced to model calls or changed the launcher. There are no accuracy or savings estimates for these reminders. Reproduce both checks with `node eval/agent/repair/screen.mjs` and `node eval/agent/function/screen.mjs`.

## Single-value lookups

The [record lookup study](records/README.md) cut model calls from 54 to 42 per client in the completed blocks. Claude Code passed 32 → 34 tasks overall but fell from 12 → 10 in one repeat. An earlier Codex call failed with unknown usage. Automatic lookup stays disabled. [Try the conversion check](https://dattadhebe.github.io/ape/agents/#records) and see how a request for a weekday differs from a request for a date.

Coverage varied sharply with wording. The first [table rule](table/README.md) answered 1/12 new tasks, the [second rule](lookup/README.md) deferred all 16 and a separate [broader rule](pasted/README.md) answered 4/20. These offline screens used different questions. They have no measured cost comparisons.

## Grouped requests

The [grouping experiment](batch/README.md) used 236 measured calls, including two retries. Codex went from 72 to 45 calls and Claude Code from 72 to 47. Both clients lost a first-pass code repair. Codex classification cleared the cost and accuracy thresholds, but the detector selected a request that depended on previous context. All grouping stays disabled. [Explore the results by workload](https://dattadhebe.github.io/ape/agents/#batch).

## Automatic JSON delivery

Both clients cleared the 30% threshold in the [new automatic JSON study](automatic/README.md). The detector selected 14 of 16 requests and stayed out of all 60 unrelated or ambiguous language checks. Codex passed 20 → 37 of 48 exact checks and Claude Code passed 4 → 34. Estimated cost per correct delivery fell 45.9% and 88.2% at unchanged total usage. Ten unwrapped replies still contained wrong answers. [Try the detector locally in your browser](https://dattadhebe.github.io/ape/agents/#raw) or [start a verified local session](automatic/README.md#run-it-locally).

These gains apply to a specific local output format. The other workloads still lack consistent savings. The project installer remains unchanged.

## Classification with one example

The [120-attempt study](decision/README.md) tested whether an automatic example helps an agent choose one label. The selector reached none of the 14 original Codex mistakes or the 11 Claude Code mistakes. All changes in first-pass accuracy came from requests that were identical across runs. [Explore the results](https://dattadhebe.github.io/ape/agents/#decision) and see how much accuracy would need to improve at the measured spending level.

## Screen a candidate offline

Run `node eval/agent/preflight.mjs` to check the classification selector against just the original outcomes. For a new experiment, use a development sample or previously scored baseline. Mark which requests the proposed rule selects before looking at their grades. Keep future evaluation cases separate.

The check assumes every selected failure becomes a first-pass success, all original successes remain correct and total spending stays fixed. If even that falls short of 30%, the result gives the minimum proportional spending cut needed across all repeats. “Worth testing” only means that the arithmetic permits the target. Actual model calls, setup and accuracy still need measurement.

Run `node eval/agent/preflight.mjs --stdin` with a JSON object containing `plan` and `rows`. Use the [scorecard](score.mjs) format for one agent and workload. For example, save this as `sample.local.json` and pipe it in with `Get-Content -Raw sample.local.json | node eval/agent/preflight.mjs --stdin` in PowerShell.

```json
{
  "plan": {
    "ids": ["a", "b"], "repeats": 2, "uses": 200,
    "rates": {"input": 1, "output": 4, "cacheRead": 0.1, "cacheWrite": 1.25},
    "setup": {"baseline": 0.001}
  },
  "rows": [
    {"id":"a","repeat":1,"arm":"baseline","selected":false,"first":true,"success":true,"input":90,"output":4,"cacheRead":0,"cacheWrite":0,"extraCost":0},
    {"id":"b","repeat":1,"arm":"baseline","selected":true,"first":false,"success":false,"input":92,"output":3,"cacheRead":0,"cacheWrite":0,"extraCost":0},
    {"id":"a","repeat":2,"arm":"baseline","selected":false,"first":true,"success":true,"input":85,"output":4,"cacheRead":5,"cacheWrite":0,"extraCost":0},
    {"id":"b","repeat":2,"arm":"baseline","selected":true,"first":false,"success":false,"input":87,"output":3,"cacheRead":5,"cacheWrite":0,"extraCost":0}
  ]
}
```

Use anonymous IDs, one row per task per repeat and disjoint token counts. Rates are per million tokens. Setup is a one-time amount and extra cost is per attempt in the same currency. This screen supports a single attempt without retries. With fewer than two repeats, zero baseline successes or zero baseline spend in any comparison, the result is inconclusive. No prompts, replies or API keys are needed.

## Mixed requests and cache reuse

Two new comparisons add **300 distinct attempts** on twenty tasks. Each client handled five code repairs, five extraction requests, five classification requests and five writing requests in three rotations. A [format detector](mixed/README.md) tried to identify the required reply format automatically. It recognized only two of the twenty requests. Claude Code passed 2/15 extraction checks originally and 7/15 after automatic formatting. Codex improved from 9/15 to 10/15. No other type of reply changed.

We also [tested cache reuse](cache/README.md) while keeping every client home empty. The original Claude Code calls serve as the baseline for both comparisons. Codex has a separate baseline with background Git transfers disabled. The [interactive comparison](https://dattadhebe.github.io/ape/agents/#reuse) shows why a smaller fresh-input count can coexist with a higher total token count. Adjust the cache price to see which results depend on a discount.

## JSON in an installed project

On [ten fresh extraction requests](delivery/README.md), a fixed JSON pipeline improved first-attempt delivery in Codex from 12/30 to 29/30. Estimated cost per correct delivery fell 58.6% overall and at least 40% in each repeat. Claude Code improved from 1/30 to 30/30, but two baseline repeats had zero successes. Its comparison is inconclusive. The [earlier automatic detector](https://dattadhebe.github.io/ape/agents/#automatic) missed every eligible request and stays off. [Try the opt-in pipeline](delivery/README.md#try-a-project-with-a-fixed-output-contract).

**Historical Codex results below have a limitation.** The local Qwen template omitted developer messages even when the CLI sent them. The [role check and adapter](delivery/README.md#how-we-checked-the-instructions) confirm the problem and preserve those instructions in the new project JSON study. The original counts remain available for reproducibility.

## Project guide

We ran [144 more attempts](context/results.json) with the same team handbook in every project. A local selector could omit only sections the owner had marked as optional. It shortened the guide in 21/36 requests per client. Input tokens fell 21.9% in Codex and 14.1% in Claude Code. Codex passed 1/36 with the full guide and 0/36 with selection. Claude Code passed 0/36 and 2/36. Every comparison had a zero-success arm. Keep the full guide. [Read the protocol, setup costs and interruption disclosure](context/README.md#results).

## Raw JSON delivery

A parser that expects one JSON object may reject a correct answer wrapped in Markdown. We [froze the filter and ten new requests](https://github.com/DattaDhebe/ape/commit/38b8ee8cc900c318b9b256b6554835da6b63c38c) before testing. Each agent made 30 attempts. Each response went to two consumers, one reading the original and one applying the [filter](../../profiles/json-object.mjs). Both had to deliver the exact object on the first try. The filter had no access to expected values.

| Client | Raw → filtered passes by repeat | Total | Estimated cost per correct delivery | Reduction |
| --- | --- | ---: | ---: | ---: |
| Claude Code | 1 → 10, 1 → 10, 1 → 9 | 3 → 29 | $0.010892 → $0.001127 | 89.7% |
| Codex | 6 → 9, 7 → 8, 9 → 9 | 22 → 26 | $0.000733 → $0.000620 | 15.4% |

**No tokens were saved.** The same 47,098 Claude Code trial tokens and 23,556 Codex trial tokens count in full in both alternatives. Each also includes its agent's warmup once per 200 projected uses. More deliveries passed at the same estimated total spend. The reduction was 90%, 90% and 88.9% for Claude Code across repeats. Codex saved 33.3%, 12.5% and 0%, so keep its original behavior. Repricing all input as uncached gives the same percentages. [Inspect all 60 measured attempts](json-results.json).

One of 27 unwrapped Claude Code replies and two of six unwrapped Codex replies still failed the exact-answer test. No raw pass became a failure. This test measures formatting for ten distinct tasks. The model's ability to extract facts did not change.

### Use in an existing JSON pipeline

[Try the filter in your browser](https://dattadhebe.github.io/ape/agents/#try-json) with an example or your own reply. It runs locally. Browser text boxes normalize line endings.

From a checkout with Node.js 22 or 24, pipe the **answer text** through the filter before your existing parser. For example, in a shell with a configured [Claude Code print command](https://code.claude.com/docs/en/cli-reference), add the pipe once to a script that receives a task in `$request`.

```sh
claude -p --output-format text "$request" | node profiles/json-object.mjs
```

The agent uses your configured provider and may incur charges. To try only the filter offline, run `node profiles/json-object.mjs < reply.txt` in a POSIX shell. In JavaScript, import `jsonObject` and call it on the final text, such as the `result` field from a successful Claude Code JSON envelope. Check the agent's exit status and validate the resulting fields as usual.

Use this step only where one raw object is required. It reads one complete UTF-8 reply, preserves the exact contents of a single plain or JSON fence around a parseable object, and passes other input through. It never sends or stores text. Remove the pipe to disable it. Interactive sessions and project instructions stay unchanged.

## Direct answers

After seeing simulated tool calls and unwanted formatting in the first experiment, we [froze a one-line instruction and twelve fresh requests](https://github.com/DattaDhebe/ape/commit/bcf6ebc7a0c976759e7b3031c249c5dacc526f3d). Both agents loaded the instruction automatically in all 72 treatment trials. The same observer verified each original request, the tool definitions and one inference per attempt. A blinded reviewer scored the 30 distinct writing responses together.

| Agent | Workload | Original → direct passes out of 9 | Estimated cost per success |
| --- | --- | ---: | ---: |
| Codex | Code fixes | 3 → 4 | $0.001768 → $0.001218 |
| Codex | Extraction | 6 → 5 | $0.000708 → $0.000948 |
| Codex | Classification | 3 → 3 | $0.001085 → $0.001113 |
| Codex | Writing | 1 → 5 | $0.008138 → $0.000935 |
| Claude Code | Code fixes | 5 → 5 | $0.002053 → $0.001773 |
| Claude Code | Extraction | 0 → 0 | undefined → undefined |
| Claude Code | Classification | 3 → 3 | $0.002558 → $0.002075 |
| Claude Code | Writing | 4 → 4 | $0.002340 → $0.001992 |

Codex passed 13/36 originally and 17/36 with the instruction. Code fixes looked 31.1% cheaper overall, but cost rose 31.7% in the first repeat and estimated savings fell to 28.5% with uncached pricing. Writing had no baseline passes in two repeats. Extraction accuracy fell. Claude Code passed 12/36 in each setup. All three of its measurable cost improvements reversed with uncached pricing. **Keep the original behavior.**

The [predeclared diagnostic](replication-plan.json) found exact objects inside forbidden Markdown fences in eight original and four direct Claude Code replies, and two original and one direct Codex reply. They remain failures in the [144 prompt trials](replication-results.json). This finding motivated the separate JSON experiment above.

## All four checks

The profile loaded in all 72 experimental trials. **Keep the original behavior on this configuration.** None of the eight [recorded comparisons](results.json) met the target. Codex passed 10/36 without the profile and 8/36 with it. Claude Code passed 11/36 without it and 10/36 with it.

| Agent | Workload | Original → routine passes | Estimated cost per success, original → routine |
| --- | --- | ---: | ---: |
| Codex | Code fixes | 3 → 3 | $0.001304 → $0.001530 |
| Codex | Extraction | 3 → 1 | $0.001311 → $0.004920 |
| Codex | Classification | 4 → 1 | $0.000795 → $0.004720 |
| Codex | Writing | 0 → 3 | undefined → $0.002084 |
| Claude Code | Code fixes | 0 → 3 | undefined → $0.002769 |
| Claude Code | Extraction | 1 → 0 | $0.009266 → undefined |
| Claude Code | Classification | 5 → 4 | $0.001505 → $0.001630 |
| Claude Code | Writing | 5 → 3 | $0.001843 → $0.002708 |

Every row represents nine attempts in each setup. Prices use observed cache counts. Improvements from zero passes are worth investigating, but there is no baseline cost per success in those rows. The [interactive comparison](https://dattadhebe.github.io/ape/agents/) shows the three repeats separately.

## One relevant check

The [local selector](../../profiles/select.mjs) looks for an explicit task in English. It skips quoted examples and marked input where possible. It chooses no extra instruction when it finds competing requests or cannot identify the task. None of the rules can rewrite the original request. Across the 12 questions it identified eight correctly and skipped four. The 24 selected calls per agent include nine code, nine writing, three classification and three extraction attempts. There was no additional inference call.

The [second experiment](selective-results.json) added 72 attempts to the initial 144 and reused the same original comparison group. The selector author used separate development examples. Reuse of this small evaluation suite makes the comparison exploratory. **Neither experiment qualified for deployment.**

| Agent | Workload | Original → selective passes | Estimated cost per success, original → selective |
| --- | --- | ---: | ---: |
| Codex | Code fixes | 3 → 0 | $0.001304 → undefined |
| Codex | Extraction | 3 → 1 | $0.001311 → $0.004225 |
| Codex | Classification | 4 → 2 | $0.000795 → $0.002379 |
| Codex | Writing | 0 → 0 | undefined → undefined |
| Claude Code | Code fixes | 0 → 2 | undefined → $0.005123 |
| Claude Code | Extraction | 1 → 0 | $0.009266 → undefined |
| Claude Code | Classification | 5 → 6 | $0.001505 → $0.001273 |
| Claude Code | Writing | 5 → 4 | $0.001843 → $0.002371 |

Claude Code classification improved by one answer and cost an estimated 15.4% less per success. Its repeated results varied. Unchanged questions also varied across separate runs. We include those attempts in every total. A gain on one small sample does not justify enabling this policy.

Claude Code ran a local [UserPromptSubmit hook](https://code.claude.com/docs/en/hooks#userpromptsubmit) automatically in a fresh project. The Codex hook did not run in an untrusted project. Codex [requires hook review](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks). For Codex only, the test runner selected the check before launch and wrote it to the temporary project's AGENTS.md. That measures the effect of the selected instruction, without establishing automatic hook activation in Codex. No user configuration or hook trust was changed.

## Independent component tests

We also tested two optional behaviors on synthetic sequences. Both remain off in the installer. Neither sequence measures actual task performance or spending.

- **Remembering project commands.** Run `node eval/agent/learn.mjs`. An in-memory learner required two distinct successful sessions for the same project fingerprint. Out of 15 requests it offered four useful hints, skipped ten and gave one stale hint after an environment change. A failed outcome cleared that hint. The hints added 149 characters.
- **Repeated failures.** Run `node eval/agent/loops.mjs`. One advisory was allowed per turn after three identical failures with no progress. It caught two of three stalls and one stall after a state change. It missed an alternating cycle and warned on one of four productive retries. It never stops a turn.

Run `node eval/agent/loops.mjs --compare` to test alternating failures on 13 additional synthetic sequences. Watching for two failures alternating twice raised detection from 1/5 to 4/5 stalls, but also raised false alarms from 1/8 to 2/8 productive or uncertain sequences. Both rules missed a three-operation cycle. Leave alternating detection off by default.

## Pricing a second model

The [routing calculator](routing.mjs) estimates how cheap a secondary model would need to be to meet the 30% target. Give `routing(plan, rows)` measured pairs from **one agent and workload**. Use the [score format](score.mjs) with `secondary` in place of `optimized` in setup costs and trial arms. Include the cost of failed calls and fallback attempts. The [synthetic tests](../../test/agent-routing.test.mjs) show how to represent repeated trials.

It holds setup and non-token charges fixed and scales the secondary model's four token rates together. A maximum multiplier of 0.5 means the secondary rates must be at most half the baseline rates. The calculator checks each repeat as well as the combined result. A first-attempt regression rules out the affected comparison at any price. Zero passes leave the comparison undefined. The [two-model study](route/README.md) uses a separate calculation because the measured warmup is also billed entirely in tokens. It scales that cost with the model’s other token charges.

## How other optimizers measure gains

These results come from different models and workloads. Each answers a different cost question.

| Approach | Reported result | What to check locally |
| --- | --- | --- |
| [Prompt repetition](https://arxiv.org/abs/2512.14982) | The authors found accuracy gains on several non-reasoning models when the request appeared twice in one call. | Include the second copy in input costs. Our small [development pilot](decision/README.md#development-cost) moved the two clients in opposite directions. |
| [GEPA's lower-cost prompt search](https://gepa.dev/blog/2026/09/29/optimize-cheap-deploy-strong/) | In one HotpotQA comparison, testing candidate prompts on a cheaper model cut optimization cost from $102 to $7. Accuracy after deployment went from 50.4% to 59.4%. | Count tuning once and retest on the deployment model. The dollar comparison covers prompt search. |
| [Anthropic's dynamic web filtering](https://claude.com/resources/articles/improved-web-search-with-dynamic-filtering) | Across two search benchmarks and two models, input token use fell 24% on average. Sonnet 4.6 improved from 33.3% to 46.6% on BrowseComp. Price-weighted usage rose for Opus 4.6. | Include output and tool costs. A smaller input can still cost more. |
| [LLMLingua-2, Table 3](https://aclanthology.org/2024.findings-acl.57.pdf#page=7) | On GSM8K, exact match was 78.85% at 2,366 tokens, 79.08% at 457 and 77.79% at 178. | Check each compression level on unseen examples. The shortest setting lost accuracy. |

## Learning from a rejected rewrite

In a separate direct Ollama test, a failed answer repeated a label requested inside a ticket. The [feedback experiment](feedback.mjs) detected the match and added a fixed reminder to classify the underlying issue. It kept all previous fixed requirements and copied no customer text into the prompt. Run `node eval/agent/feedback.mjs --uses 200` with the recorded model to repeat the 30 calls.

The [recorded result](feedback-results.json) was a rejection. Both prompts passed 5/6 development checks. On nine separate tickets the original passed 9/9 and the revised candidate passed 7/9. Token use fell from 1,218 to 876. With a projected 200 future requests, estimated cost per correct answer **rose 18.8%** from $0.000141 to $0.000168. The revised path paid 5,077 setup tokens including the original experiment and both test rounds. The nine tickets had been used in earlier work, so this test is exploratory. These are direct model calls outside both agents.

## Original experiment

The [protocol](plan.json) and [12 synthetic tasks](heldout.json) were [committed before collection](https://github.com/DattaDhebe/ape/commit/ac2fe4fead7c76d614c3cd153feae8fad766c680). The prompts, acceptance criteria, trial count and volume were fixed before seeing answers. The profile was written without access to the held-out questions or answers. Use separate development examples for future revisions.

Each arm ran 12 tasks three times in a rotating order. Every attempt used a new Git directory, agent home and CLI process. The baseline directory contained no project rules. The experimental arm used the actual installer to add a [short instruction file](../../profiles/routine.md) and its Claude Code import. The user request was unchanged. The agent selected the relevant check during generation. There was no separate model call to rewrite the request.

- Codex CLI 0.177.4 and Claude Code 2.1.351 ran on Windows with local Ollama 0.40.22 and `qwen2.5-coder:7b`. Both arms used the same model digest and default sampling. Codex warned that it used fallback model metadata. Claude Code reported an unrecognized model. Both sent requests to the local model.
- The tasks were self-contained. Codex used read-only mode with shell, web search, goals and multiple agents disabled. Claude Code ran without built-in tools or MCP servers. The two clients have different built-in context. Compare each client against its own baseline. This test covers single-turn answers, including returning repaired code, without editing files.
- A [local observer](runtime.mjs) checked the submitted request, model and hash of the tool definitions. For the experimental arm it also checked that the complete installed profile reached the model. One local inference per trial was required. A textual tool request counted as an answer and was graded like any other. No wrong answer was retried.
- [Code repairs](code-grade.mjs) had to pass all hidden test inputs. A separate Node process received the proposed function and inputs without expected answers. The grader is for this synthetic suite only. Use an external sandbox for untrusted code. Extraction required exact JSON objects. Classification required a case-sensitive label. Writing needed all four criteria to pass. An AI reviewer judged distinct answers without seeing the agent, treatment, cost or repeat. Those judgments involve interpretation.

## Reading the cost estimate

First-attempt accuracy is the number of passing first attempts divided by all attempts. Each prompt experiment has three distinct tasks per workload and three repeats, so a single changed answer moves its reported accuracy by 11.1 percentage points. The separate delivery test has ten tasks and three repeats. Eventual and first-attempt accuracy are identical because there were no retries.

We priced one million input, output, cached read and cache write tokens at $1, $4, $0.10 and $1.25 respectively. These are illustrative rates. Ollama issued no invoice. Each 200-request workload projection includes one warmup at its observed cost, plus the average cost of every attempted task multiplied by 200. Divide by the projected number of successes. Failed trials still cost tokens. Zero successes leave the cost per success undefined. The installer makes no model calls. Local hardware, evaluation, software development and human review costs are excluded.

The same warmup policy did not produce equal cache hits. The first baseline Claude Code block reused much less context than later blocks. The all-uncached estimate prices all input at the same rate to show how sensitive the result is to that difference. It is a recalculation of the same trials. The demo requires both price scenarios to pass before recommending a change. Sampling is variable and a few repeated tasks cannot establish statistical significance.

## Reproduce

Run `node --test` from the repository root with Node.js 22 or 24 to check the frozen inputs, cost calculations and generated demo offline. The public records omit raw answers and transcripts. The offline tests can verify arithmetic and consistency but cannot independently regrade the original private working files.

For fresh results, use a clean checkout, Git, both native CLIs and the exact installed model and versions in the protocol. Set `APE_CLAUDE_BIN` to a native executable if Claude Code is outside PATH. Only the live runs contact local Ollama on port 11434. Each client uses its own isolated temporary directories. The following commands create local checkpoints under `.agent-local/trials/`. Resume interrupted collection with the same command. Keep that folder private.

### Raw JSON delivery and direct answers

The [JSON delivery plan](json-plan.json) and [direct answer plan](replication-plan.json) inherit the original settings. They use independent requests and separate checkpoints. You can run either without collecting the original suite.

```sh
node eval/agent/json.mjs collect
node eval/agent/json.mjs score
```

```sh
node eval/agent/direct.mjs
node eval/agent/report.mjs blind replication
```

Have a reviewer fill only the `checks` fields in `replication-review.local.json` with four binary digits in rubric order, 1 for pass and 0 for fail. Keep them blind to client, cost, arm and repeat. Run `node eval/agent/report.mjs score replication`. The two experiments write structured results to `json-measurements.local.json` and `replication-measurements.local.json`.

### Original and selective instructions

```sh
node eval/agent/collect.mjs codex
node eval/agent/collect.mjs claude
node eval/agent/report.mjs blind baseline
```

In `baseline-review.local.json`, fill each `checks` field with four binary digits in rubric order. Use 1 for pass and 0 for fail. Leave other fields unchanged. Keep the reviewer blind to the underlying runs. Then start the comparison.

```sh
node eval/agent/report.mjs score baseline
node eval/agent/routine.mjs codex
node eval/agent/routine.mjs claude
node eval/agent/report.mjs blind paired
```

Review `paired-review.local.json` in the same way, keeping earlier grades for identical answers. Run `node eval/agent/report.mjs score paired` for the local comparison. Publish only the reviewed structured measurements. Run `node scripts/export-agent-results.mjs` after updating the public record to refresh the demo.

For the selective experiment, run `node eval/agent/selective.mjs codex` and `node eval/agent/selective.mjs claude`, then `node eval/agent/report.mjs blind selective`. Review only the ungraded answers in `selective-review.local.json` and run `node eval/agent/report.mjs score selective`. It is important to use the same baseline records. The public exporter rejects a changed baseline or tool configuration.
