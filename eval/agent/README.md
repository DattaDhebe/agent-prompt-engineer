# Cost per successful task

[Compare the results](https://dattadhebe.github.io/agent-prompt-engineer/agents/) or inspect the [per-attempt counts and grades](results.json). These figures describe two local command-line clients running the same Ollama model. They cannot predict the bill or accuracy of a hosted Codex or Claude model.

## All four checks

The profile loaded in all 72 experimental trials. **Keep the original behavior on this configuration.** None of the eight comparisons met the target. Codex passed 10/36 without the profile and 8/36 with it. Claude Code passed 11/36 without it and 10/36 with it.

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

Every row represents nine attempts in each setup. Prices use observed cache counts. Improvements from zero passes are worth investigating, but there is no baseline cost per success in those rows. The [interactive comparison](https://dattadhebe.github.io/agent-prompt-engineer/agents/) shows the three repeats separately.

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

## Learning from a rejected rewrite

In a separate direct Ollama test, a failed answer repeated a label requested inside a ticket. The [feedback experiment](feedback.mjs) detected the match and added a fixed reminder to classify the underlying issue. It kept all previous fixed requirements and copied no customer text into the prompt. Run `node eval/agent/feedback.mjs --uses 200` with the recorded model to repeat the 30 calls.

The [recorded result](feedback-results.json) was a rejection. Both prompts passed 5/6 development checks. On nine separate tickets the original passed 9/9 and the revised candidate passed 7/9. Token use fell from 1,218 to 876. With a projected 200 future requests, estimated cost per correct answer **rose 18.8%** from $0.000141 to $0.000168. The revised path paid 5,077 setup tokens including the original experiment and both test rounds. The nine tickets had been used in earlier work, so this test is exploratory. These are direct model calls outside both agents.

## Experiment

The [protocol](plan.json) and [12 synthetic tasks](heldout.json) were [committed before collection](https://github.com/DattaDhebe/agent-prompt-engineer/commit/ac2fe4fead7c76d614c3cd153feae8fad766c680). The prompts, acceptance criteria, trial count and volume were fixed before seeing answers. The profile was written without access to the held-out questions or answers. Use separate development examples for future revisions.

Each arm ran 12 tasks three times in a rotating order. Every attempt used a new Git directory, agent home and CLI process. The baseline directory contained no project rules. The experimental arm used the actual installer to add a [short instruction file](../../profiles/routine.md) and its Claude Code import. The user request was unchanged. The agent selected the relevant check during generation. There was no separate model call to rewrite the request.

- Codex CLI 0.177.4 and Claude Code 2.1.351 ran on Windows with local Ollama 0.40.22 and `qwen2.5-coder:7b`. Both arms used the same model digest and default sampling. Codex warned that it used fallback model metadata. Claude Code reported an unrecognized model. Both sent requests to the local model.
- The tasks were self-contained. Codex used read-only mode with shell, web search, goals and multiple agents disabled. Claude Code ran without built-in tools or MCP servers. The two clients have different built-in context. Compare each client against its own baseline. This test covers single-turn answers, including returning repaired code, without editing files.
- A [local observer](runtime.mjs) checked the submitted request, model and hash of the tool definitions. For the experimental arm it also checked that the complete installed profile reached the model. One local inference per trial was required. A textual tool request counted as an answer and was graded like any other. No wrong answer was retried.
- [Code repairs](code-grade.mjs) had to pass all hidden test inputs. A separate Node process received the proposed function and inputs without expected answers. The grader is for this synthetic suite only. Use an external sandbox for untrusted code. Extraction required exact JSON objects. Classification required a case-sensitive label. Writing needed all four criteria to pass. An AI reviewer judged distinct answers without seeing the agent, treatment, cost or repeat. Those judgments involve interpretation.

## Reading the cost estimate

First-attempt accuracy is the number of passing first attempts divided by all attempts. Each workload has three distinct tasks and three repeats, so a single changed answer moves its reported accuracy by 11.1 percentage points. In this experiment eventual and first-attempt accuracy are identical.

We priced one million input, output, cached read and cache write tokens at $1, $4, $0.10 and $1.25 respectively. These are illustrative rates. Ollama issued no invoice. Each 200-request workload projection includes one warmup at its observed cost, plus the average cost of every attempted task multiplied by 200. Divide by the projected number of successes. Failed trials still cost tokens. Zero successes leave the cost per success undefined. The installer makes no model calls. Local hardware, evaluation, software development and human review costs are excluded.

The same warmup policy did not produce equal cache hits. The first baseline Claude Code block reused much less context than later blocks. The all-uncached estimate prices all input at the same rate to show how sensitive the result is to that difference. It is a recalculation of the same trials. The demo requires both price scenarios to pass before recommending a change. Sampling is variable and a few repeated tasks cannot establish statistical significance.

## Reproduce

Run `node --test` from the repository root with Node.js 22 or 24 to check the frozen inputs, cost calculations and generated demo offline. The public records omit raw answers and transcripts. The offline tests can verify arithmetic and consistency but cannot independently regrade the original private working files.

For fresh results, use a clean checkout, Git, both native CLIs and the exact installed model and versions in the protocol. Set `APE_CLAUDE_BIN` to a native executable if Claude Code is outside PATH. Only the live runs contact local Ollama on port 11434. Each client uses its own isolated temporary directories. The following commands create local checkpoints under `.agent-local/trials/`. Resume interrupted collection with the same command. Keep that folder private.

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
