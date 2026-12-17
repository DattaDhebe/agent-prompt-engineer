# Can a single example improve label accuracy?

**Keep the original request.** The [experimental rule](../../../profiles/decision.mjs) selected one of ten classification requests. Both agents answered that request correctly in every repeat, with and without the example. The selector missed every original error. [Explore the results and the accuracy needed for a saving](https://dattadhebe.github.io/agent-prompt-engineer/agents/#decision).

| Agent | First passes out of 30 | Passes by repeat, out of 10 | Estimated cost per correct task | Change |
| --- | ---: | --- | ---: | ---: |
| Codex | 16 → 13 | 4 → 4, 6 → 5, 6 → 4 | $0.003829 → $0.004711 | 23.0% higher |
| Claude Code | 19 → 17 | 5 → 5, 7 → 6, 7 → 6 | $0.001058 → $0.001185 | 12.0% higher |

These are results for the entire run, including abstentions. **All changes in pass counts occurred on unchanged prompts.** Three original Codex passes became failures. Claude Code gained one pass and lost three. The experiment gives no evidence that the example caused those changes. There was only one distinct selected task and no opportunity to improve it.

## Cost and accuracy

Each setup pays for one warmup at a projected volume of 200 tasks. We price every trial, including failures, at illustrative rates per million tokens of $1 for fresh input, $0.10 for cache reads, $1.25 for cache writes and $4 for output. The local model issued no bill. Electricity and elapsed time are outside these estimates. Both arms had zero cache writes, extra tool charges, retries and fallback calls. Eventual pass counts equal first-attempt counts.

| Agent and setup | Fresh input | Cache reads | Output | Warmup cost | Projected cost for 200 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex original | 49,021 | 109,954 | 115 | $0.005242 | $0.408418 |
| Codex automatic | 49,044 | 109,950 | 103 | $0.005238 | $0.408245 |
| Claude Code original | 16,235 | 33,043 | 79 | $0.001585 | $0.133954 |
| Claude Code automatic | 16,243 | 33,059 | 88 | $0.001582 | $0.134255 |

The token columns exclude warmups. The example adds input on selected turns. Temporary paths and other client context can vary in length across fresh processes. Repricing every input token at the fresh rate raises estimated cost per correct task by 23.1% for Codex and 11.9% for Claude Code relative to their original setups.

The [offline screen](../README.md#screen-a-candidate-offline) uses only baseline outcomes. It finds zero reachable errors out of 14 for Codex and 11 for Claude Code. At unchanged spend, perfect performance on every selected request would save 0% in either client. A 30% target therefore requires at least a 30% total spending cut if results on all other requests stay fixed.

The [calculator](impact.mjs) asks a second question using each setup's actual token counts. At the observed cache prices, Codex would need eight additional passes over the baseline across the three repeats to save 30% in each repeat and overall. Claude Code would need more than ten passes in each of two ten-task repeats. It would have to reduce spending even with perfect answers. This calculation preserves original passes and assumes only selected failures can improve. It cannot certify a candidate.

## Development cost

Before freezing the experiment, four small pilots compared prompt formats on two separate sets of six synthetic development requests. One included [repeating the request](https://arxiv.org/abs/2512.14982) in a single call. On the second set, the first-pass count changed from 4 to 1 for Codex and 2 to 3 for Claude Code. These exploratory runs used different cache histories within a block. We used them to choose a candidate and kept them out of the evaluation counts.

Each client used 60 development calls and four warmups. The [aggregate usage](development.json) includes each pilot's warmup. A user who installs a fixed rule would never run those pilots. As a separate sensitivity check, charging all 64 calls for the respective client once to the candidate adds $0.141703 for Codex and $0.053158 for Claude Code. At 200 uses and observed cache prices, cost per correct task then rises by 65.7% and 56.4% respectively. The calculator lets you include this expense when estimating the accuracy needed.

## What was fixed before the run

We [froze the study](https://github.com/DattaDhebe/agent-prompt-engineer/commit/7e3a23b0848a70adb31b877b63fcb8f9f4eae3f4) before evaluating the [ten new synthetic requests](tasks.json) or [60 separate recognition checks](../../../test/fixtures/decision-intent.json). An independent review confirmed the ten answer keys and all intent labels. The detector recognized 6 of 24 eligible requests and changed none of the 36 unrelated or ambiguous requests. Results on these small English samples do not establish safety or coverage elsewhere.

- The [plan](plan.json) pins the model, clients, code and input files. Each block starts a fresh local single-lane Ollama server with a 12,288-token context and an empty Git project containing the installed instructions. Both setups retain the full guide and the Codex developer messages.
- The runner uses Codex CLI 0.177.4 and Claude Code 2.1.351, both with local `qwen2.5-coder:7b` on Ollama 0.40.22. Each task starts a fresh read-only client. The model stays resident after the warmup. Order is original then automatic in Codex and automatic then original in Claude Code. Each repeat rotates the starting task.
- The candidate sees only request text. For selected requests it appends one rule example and leaves the entire original request intact. The [scorer](report.mjs) grades only the raw final label after trimming outer whitespace, with case preserved. The shared collector's formatting alternative is ignored.
- A candidate needs at least 30% savings per correct answer with no loss in first-pass accuracy overall and in every repeat at both prices. The plan also requires an accuracy gain on selected requests with no repeat losing accuracy there, zero false selections on the language checks and independent replication before deployment.

## Reproduce

Use Node.js 22 or 24 from the repository root. The first four commands use only the published files. The verifier checks the frozen inputs, schedule, usage and arithmetic. The public [numeric records](results.json) omit raw replies, so independent grading requires a new local run.

```sh
node eval/agent/decision/run.mjs audit
node eval/agent/decision/report.mjs verify
node eval/agent/preflight.mjs
node --test test/decision.test.mjs test/preflight.test.mjs test/agent-results.test.mjs
```

To collect new calls, use a fresh checkout with the pinned clients and local model installed. Set `APE_CLAUDE_BIN` if Claude Code is outside PATH. These two commands run 120 scored turns plus four warmups, then save a local summary. The runner refuses to overwrite prior blocks. Keep raw logs under the ignored `.agent-local/trials/` directory.

```sh
node eval/agent/decision/run.mjs both
node eval/agent/decision/report.mjs score
```
