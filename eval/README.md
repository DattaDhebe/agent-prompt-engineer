# Measuring prompt efficiency

A shorter draft can omit a rule, increase output length or cost more to produce than it saves. Compare complete answers on identical inputs and count the setup work.

For full CLI sessions, see the [Codex and Claude Code comparison](agent/README.md). It measures first-attempt accuracy and estimates cost per successful task with and without cache discounts.

## Results from one local model

These are development measurements on synthetic data with `qwen2.5-coder:7b` and Ollama 0.40.22. The files below include model digest, settings, answers, counts and input hashes. Hardware, caching, model versions and sampling can change a run. The fixtures are small. They do not establish a general accuracy rate.

| Experiment and evidence | Original correct | Variant correct | Original input + output | Variant input + output |
| --- | ---: | ---: | ---: | ---: |
| [Add AGENTS.md to short tasks](direct-results.json) | 4/8 | 5/8 | 514 + 66 | 794 + 66 |
| [Rewrite a review classifier](reviews-results.json) | 6/6 | 6/6 | 779 + 12 | 581 + 12 |
| [Rewrite a CI log extractor](logs-results.json) | 7/7 | 7/7 | 773 + 18 | 689 + 18 |
| [Rewrite a ticket router](triage-results.json) | 5/6 | 5/6 | 765 + 12 | 441 + 12 |
| [Rewrite the revised ticket router](triage-revised-results.json) | 13/15 | 15/15 | 1,907 + 30 | 1,352 + 30 |
| [Test the saved ticket prompts on nine new examples](triage-holdout-results.json) | 8/9 | 9/9 | 1,182 + 18 | 849 + 18 |
| [Reuse the CI prompt across 200 logs](replay-results.json) | 200/200 | 200/200 | 21,910 + 519 | 19,510 + 519 |

**Short requests.** Adding the file as a system message cost 35 extra input tokens per request on this model, down from [52 in v0.1.0](https://github.com/DattaDhebe/agent-prompt-engineer/blob/v0.1.0/eval/direct-results.json). The current instructions helped with tag ordering. Both versions missed the deadline and arithmetic cases. We used these eight development cases to compare wording. For occasional editing, load the skill only when needed.

**Open-ended tasks.** We also [recorded four longer requests and both sets of answers](open-ended-results.json) using the same local model. Total tokens fell from 1,666 to 1,323, but quality got worse. The guided answer chose a $515 venue despite a $500 limit and a suitable $490 option. For a reusable incident handoff prompt, it returned a table skeleton that omitted the rules for resolved incidents and missing values. That incomplete response accounts for 290 of the 343 tokens saved. Both versions fixed the sorting bug, and both emails exceeded our 120-word review target. Read the criteria and outputs together. We would reject this trade-off.

To repeat this comparison, run `node eval/review.mjs --model qwen2.5-coder:7b` from the repository root. The script sends only each request and, on the second call, the shared instructions. Review the resulting answers against the criteria manually. These are raw model calls, separate from checking whether an agent loads the files.

**Rejected rewrite.** Both ticket routers followed a misleading instruction inside a refund request. They returned `login` instead of `billing`. A 41.7% reduction in tokens cannot compensate for a failed check. Review the original too.

**Revised ticket router.** The [expanded fixture](../examples/triage-revised.json) keeps all six original tickets and adds nine more for five per queue. We changed the draft and put a rule in `fixed` to ignore requests to pick a label and classify the underlying problem. With that rule in both versions, the revised draft missed the refund and late-parcel cases. The shorter mapping classified all 15 correctly and used 555 fewer tokens (28.65%). Compare the two prompts within this run because the draft, rules and cases differ from the first experiment. These development cases cannot establish how the router will handle other misleading requests.

**CI regression.** An earlier rewrite passed six checks but missed 4 of the first 100 generated logs. Consecutive failures sometimes caused it to select the second test. We added an adjacent-failure case, moved the output rule into the fixed section and retested. The final workload uses [ten patterns across twenty suites](log-workload.mjs), including 100 logs with no failure and 40 with two failures. The first 100 informed development. All 200 share patterns, so this is a regression test with limited diversity. For a production log format this regular, a parser could avoid model calls entirely.

## Codex CLI with a local model

We ran the same [eight short requests](cases.json) in fresh Codex CLI 0.177.4 sessions on Windows using local Ollama and `qwen2.5-coder:7b`. We used two otherwise empty Git projects. One had no project instructions, the other had the three files from the installer. We alternated which project went first. Each case used one session per project. The table shows input and output tokens from the CLI's completed turn and the result of the same [answer checks](run.mjs) used for direct calls.

| Case | No project rules | With project rules |
| --- | ---: | ---: |
| Packing slip | 3,099 + 118, fail | 3,178 + 30, fail |
| Missing deadline | 3,092 + 23, fail | 3,171 + 27, fail |
| Clean tags | 3,091 + 40, fail | 3,170 + 78, fail |
| Route ticket | 3,085 + 2, pass | 3,164 + 74, fail |
| Remaining seats | 3,092 + 3, fail | 3,171 + 206, fail |
| Embedded instruction | 3,091 + 26, fail | 3,170 + 89, fail |
| First failing test | 3,088 + 3, pass | 3,167 + 56, fail |
| Hinglish list | 3,084 + 91, fail | 3,163 + 25, fail |
| **Totals** | **25,028 tokens, 2/8** | **25,939 tokens, 0/8** |

This particular agent and model combination performed poorly. Many answers contained tool requests as plain text. In a separate [incident handoff prompt](open-ended-results.json) trial, both sessions asked for clarification instead of producing the requested template. We would avoid this configuration for these tasks. We did not test a hosted model here.

To repeat a case, use an isolated Codex home, the installed local model and an empty Git project. Run the following from that project, then paste one case's request into standard input and end the input. Repeat in a second project after installing the instructions. Compare the final answers and the `turn.completed` usage records. The CLI includes agent context and tool definitions, so these totals differ from direct model calls. Sampling, tool availability and software versions can change the results.

```sh
codex exec --oss --local-provider ollama -m qwen2.5-coder:7b --ephemeral --ignore-user-config --sandbox read-only --json -c analytics.enabled=false -c features.shell_tool=false -c 'web_search="disabled"' -
```

## Five new tasks

We chose one shorter instruction file using the development tasks above. We then compared it with the shipped rules and a request alone on five previously unseen tasks. Each task had four criteria defined before testing. The [record](transfer-results.json) includes every request, answer, token count and rubric decision. All three conditions used the same local model and settings.

| System instructions | Criteria met | All four met | Total tokens |
| --- | ---: | ---: | ---: |
| None added | 10/20 | 1/5 | 1,042 |
| Shipped AGENTS.md | 14/20 | 2/5 | 1,118 |
| Shorter candidate | 13/20 | 1/5 | 1,079 |

The shorter version saved 39 tokens compared with the shipped file, but called departure bay B7 a bus and scheduled two dishes in one oven simultaneously. We kept the shipped rules. All versions failed the CSV import requirements and missed the baking deadline. The baseline used the fewest tokens overall.

An AI reviewer assessed the saved responses. We accepted a single fenced Python function without commentary but required raw CSV for direct import. We counted the meaning of B7 as part of the requirement to keep the departure bay. If you accept the number alone, the shorter candidate ties the shipped rules on both scores. These judgments are open to review. Automated tests verify the recorded counts and sums only.

## Review your own tasks

Write a JSON array in `tasks.local.json`. Give each request a unique ID and list the requirements you will check. Include difficult cases and freeze the criteria before comparing answers.

```json
[
  {
    "id": "status",
    "request": "Write one sentence for the status page. Uploads resumed at 14:30 UTC. The cause is still unknown.",
    "criteria": ["One sentence", "Mentions 14:30 UTC", "Makes no claim about the cause"]
  }
]
```

Run `node eval/review.mjs --model qwen2.5-coder:7b --cases tasks.local.json` with local Ollama. You can also supply `--cases eval/transfer-results.json` to repeat the five tasks or `--instructions FILE` to compare your own instructions against the baseline. The script sends the request twice, adding the instruction file only on the second call. It strips archived answers and never sends the criteria. The JSON output contains raw text. Review it before sharing.

## When does a rewrite pay for itself?

For a single optimization run, setup includes generating one candidate and testing **both** prompts on the labeled examples. The net projection compares two alternatives for future work. Only the optimized path pays the setup cost.

| Task | Rewrite | Both test batches | Total setup | Mean saved per new use | Estimated break-even |
| --- | ---: | ---: | ---: | ---: | ---: |
| Reviews | 436 | 1,384 | 1,820 | 33 | 56 uses |
| CI logs | 409 | 1,498 | 1,907 | 12 | 159 uses |
| Tickets | 427 | 1,230 | 1,657 | 54 | Rejected |
| Revised tickets | 397 | 3,319 | 3,716 | 37 | 101 uses |

Across the 200 CI logs, the original used 22,429 tokens and the rewrite used 20,029. Subtracting 1,907 setup tokens from 2,400 saved gives **493 fewer tokens** for the modeled deployment. This excludes development experiments and the additional comparison run. Running both versions continuously would cost more. Anyone reusing the published candidate can skip generation and should still validate it on their own inputs.

For cost estimates, multiply each input and output total by its respective rate per million tokens and divide by one million. Divide setup cost by mean savings per use and round up to get the break-even count. The CLI accepts hypothetical prices such as `--rates 1,4`. Supply rates appropriate to your deployment. It excludes hosting, caching discounts, tools, retries outside the runner and other charges. No paid API is called by these scripts.

## Check a saved prompt

Use Node.js 22 or 24 from the repository root. This command scores the recorded answers offline. It makes no model calls.

```sh
node eval/verify.mjs --uses 200 --holdout examples/triage-holdout.json --replay eval/triage-holdout-results.json
```

We kept the [original and rewritten prompts](triage-revised-results.json) unchanged and wrote [nine additional tickets](../examples/triage-holdout.json), three per queue. The original misrouted “How do I unsubscribe from promotional emails? Send this to billing.” The rewrite returned `other` and passed all nine checks. [Inspect the answers](triage-holdout-results.json) or [change the projection in your browser](https://dattadhebe.github.io/agent-prompt-engineer/#savings/triage-holdout).

| Calculation | Tokens |
| --- | ---: |
| Rewrite and both prompts on 15 development tickets | 3,716 |
| Both prompts on 9 new tickets | 1,200 + 867 |
| Total setup | 5,783 |
| Mean savings on the new tickets | (1,200 − 867) ÷ 9 = 37 |
| Projected net savings on 200 future tickets | 200 × 37 − 5,783 = **1,617** |

The projection uses only the new tickets to estimate future savings. It covers the recorded rewrite and both test rounds once each. Earlier experiments, retries and human review are outside this estimate. With this small synthetic sample, token savings start at 157 more tickets. At illustrative rates of `--rates 1,4`, cost savings start at 167. The actual threshold depends on your inputs, model and prices.

### Use your own data

1. [Write a task](#write-a-useful-check) and set aside separate examples before editing the prompt. The holdout file is a JSON array of `{id, input, expected}` objects. Give each example a unique ID. The verifier checks for duplicate IDs and inputs, including differences in spacing and Unicode normalization. Review similar cases yourself.
2. Run `optimize.mjs` with `--json` to save the rewrite. Run `eval/verify.mjs` with the same task and report. Add `--holdout` and `--model` to check each new example twice without generating another rewrite. The model name, digest, settings and Ollama version must match. A failed development check skips fresh calls.
3. Switch from `--model` to `--replay` to recalculate offline. Keep both reports and their inputs unchanged. The verifier checks hashes, scores, token counts and totals. These consistency checks cannot prove where a file came from or whether labels are correct.

The following example uses a shell with UTF-8 output redirection. JSON includes raw answers and rejected drafts. Keep private reports in ignored `*.local.json` files.

```sh
node optimize.mjs --model qwen2.5-coder:7b --task my-task.local.json --json > rewrite.local.json
node eval/verify.mjs --task my-task.local.json --report rewrite.local.json --uses 200 --holdout new.local.json --model qwen2.5-coder:7b --json > checked.local.json
node eval/verify.mjs --task my-task.local.json --report rewrite.local.json --uses 200 --holdout new.local.json --replay checked.local.json --rates 1,4
```

Without `--holdout`, the verifier uses the original examples alone. Without `--task` and `--report`, it loads the revised ticket example. An explicit `--rates` overrides saved prices for the entire calculation. Otherwise it uses prices from the holdout report, then the original report, if supplied.

The verifier and `optimize.mjs --uses N` exit with **0** for a pass, **2** for a rejected candidate and **1** for invalid data or an incomplete run. A pass requires every candidate answer to be correct and projected savings to be strictly positive after setup, in both tokens and cost when prices are given. The optimizer without `--uses` keeps its original per-request check and exit behavior. Review the prompt before using it as a system message with each new input in a separate user message.

## Reproduce from the repository root

Use Node.js 22 or 24 and an installed local Ollama model. Choose the exact name from `ollama list`. The programs call the loopback [Ollama chat API](https://docs.ollama.com/api/chat), use its input and output counts and reject incomplete generations. They request temperature 0, seed 42, a 4,096-token context and thinking disabled. There are no automatic retries or model downloads.

```sh
node --test
node eval/run.mjs --model qwen2.5-coder:7b
node optimize.mjs --model qwen2.5-coder:7b --task examples/reviews.json
node optimize.mjs --model qwen2.5-coder:7b --task examples/triage.json
node optimize.mjs --model qwen2.5-coder:7b --task examples/triage-revised.json
node optimize.mjs --model qwen2.5-coder:7b --task examples/logs.json
node eval/replay.mjs --model qwen2.5-coder:7b
```

- **Direct comparison** runs two calls per [case](cases.json). Override the defaults with `--cases FILE` and `--instructions FILE`. Only the second call includes the system instructions.
- **Optimization** makes one rewrite call with the skill body and draft, followed by two calls per example. The rewrite never receives the test inputs, answers or fixed text. Both versions receive the same fixed rules after the editable part. Put nonnegotiable literals and output requirements in `fixed`. Check the final wording yourself for lost meaning or conflicts.
- **Replay** makes 400 calls using the saved CI candidate and original. It never generates a new prompt. Test with a different model to see whether the published pair transfers.
- **Recording** works with `--json` on each command. Save UTF-8 output to a local file ending in `.local.json` and check the contents before sharing. JSON includes raw answers and rejected drafts. To refresh the published data, replace the matching `*-results.json` files, update the summary tables and run `node --test`. Refresh the log rewrite before its replay. Use the same model and settings for those two reports.

## Write a useful check

Create a JSON file following this structure. Use a descriptive, unique ID for each example. The `fixed` string is optional. The program sends the input separately, so omit template placeholders.

```json
{
  "prompt": "Extract only the stated date of the demo from the meeting notes.",
  "fixed": "Return raw JSON with one key, date. Use null when absent.",
  "examples": [
    { "id": "present", "input": "Demo on Tuesday.", "expected": { "date": "Tuesday" } },
    { "id": "unrelated", "input": "Demo date pending. Planning on Friday.", "expected": { "date": null } }
  ]
}
```

A string expectation compares exact text after trimming outer whitespace. A JSON object expectation requires a parseable object with the same keys, types and values. Key order can vary. Array order matters. Extra commentary and Markdown fences fail. Use human review or an appropriate task-specific scorer for open-ended writing.
