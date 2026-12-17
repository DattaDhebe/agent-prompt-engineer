# Automatic formatting across four workloads

**Keep automatic formatting disabled.** The new detector recognized two of the twenty distinct model requests, both for JSON extraction. The [dashboard](https://dattadhebe.github.io/agent-prompt-engineer/agents/#mixed) shows all four workloads, including every abstention and repeat.

| Local client | Code fixes | Extraction | Classification | Writing | Total passes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex | 11 → 11 | 9 → 10 | 0 → 0 | 0 → 0 | 20 → 21 of 60 |
| Claude Code | 11 → 11 | 2 → 7 | 2 → 2 | 4 → 4 | 19 → 24 of 60 |

Each workload has 15 attempts, five tasks repeated three times. Original and automatic deliveries share a single inference and the same token counts. No correct answer became incorrect. All successes were on the first attempt.

- **Codex extraction** passed 3 → 4, 3 → 3 and 3 → 3 out of five per repeat. Only one reply changed. Estimated cost per correct delivery fell 10%, from $0.003738 to $0.003365.
- **Claude Code extraction** passed 1 → 3, 0 → 1 and 1 → 3. Six replies changed and five recovered a correct answer. Estimated cost per correct delivery fell from $0.006336 to $0.001810 in aggregate. The apparent 71.4% saving is inconclusive because the second repeat had zero original successes.
- **Classification** stayed poor. A separate audit confirmed all five answer keys and the 40 code test vectors. Lowercasing the labels would not have recovered any missed classification answers.
- **Writing** received three independent blinded reviews by AI agents, with a majority decision on each criterion. These reviewers agreed unanimously on 273 of 280 criteria and all four criteria for 63 of 70 distinct answers across both studies. Nine distinct answers passed all four criteria. The 70 answers came from 75 writing attempts. Duplicate answers to a task share a grade. These judgments are not human ratings.

## What we tested

A user can ask for a particular output without providing a prompt template. A correctly generated answer can still be awkward to use if a Markdown wrapper gets in the way. This test asks whether a local rule can recognize the required format and remove that wrapper without an extra inference. We compare the original and automatically delivered version of **each identical reply**. No model tokens are saved by that step.

We [froze the detector and protocol](https://github.com/DattaDhebe/agent-prompt-engineer/commit/778ba5874938265720c5ce0536b4a2a3c02a76eb) before collection. Five independent [requests per workload](tasks.json) appear in three rotating orders. Each agent made 60 measured attempts and one warmup. The runner starts a new home for each read-only task. It checks that the shared guide and original task arrived, tool definitions stayed the same and the local model matched the [base plan](../plan.json). It uses the [Codex instruction compatibility fix](../delivery/README.md#how-we-checked-the-instructions). A single-lane local model starts cold for each client and stays loaded during the block. Count every input, cache read, cache write and output once for each consumer. Charge the same warmup once per 200 projected requests. There are no retries or extra model calls.

- Code must pass all cases for the returned JavaScript function. The 40 tests passed with the reference solutions and rejected the five broken inputs. The original grader already accepts a single matching code fence, so removing that fence alone cannot improve its score.
- Data extraction requires one raw object with the exact keys, types and values.
- Classification requires exactly the correct case-sensitive label.
- Writing receives no automatic formatting. Each distinct answer must satisfy all four frozen rubric items. We combine writing responses from this study and the [cache comparison](../cache/README.md) into one blinded review.

Each client and workload must maintain first-pass accuracy and cut cost per success by at least 30% overall and in each repeat at both price settings. Wrong selections on the independent language test or a route involving the wrong workload block deployment. At least one answer must actually change.

## Recognition checks

The first [language test](../../../test/fixtures/mixed-intent.json) was separate from the model requests. A [second detector](../../../profiles/requirements.mjs) and [second panel](../../../test/fixtures/format-generalization.json) were authored independently. We tested both detectors on both panels. Run `node eval/agent/mixed/language.mjs` to check the counts.

| Detector | Panel | JavaScript fixes | Raw objects | Single labels | False selections |
| --- | --- | ---: | ---: | ---: | ---: |
| [Original](../../../profiles/format.mjs) | First | 3/12 | 3/12 | 0/12 | 1 |
| Second | First | 6/12 | 2/12 | 3/12 | 0 |
| Original | Second | 1/10 | 1/10 | 3/10 | 1 |
| Second | Second | 0/10 | 3/10 | 3/10 | 2 |

The first detector recognized 11 of 66 eligible requests. The second recognized 17 of 66. Each incorrectly selected two of the other 66 requests. These counts check the format category only. They do not establish that a full label list was recovered or the model answered correctly. The second detector never changed the grades or answers of the original comparison.

## Reproduce both comparisons

For an offline check of the [numeric results](results.json), run `node eval/agent/mixed/report.mjs verify` and `node eval/agent/cache/report.mjs verify`. Neither loads a model.

For new calls use a clean checkout, Node.js 22 or 24, Git, the [pinned agent versions and local Ollama model](../plan.json). Put the clients and Ollama on PATH. Set `APE_CLAUDE_BIN` for a Claude Code executable outside PATH and `OLLAMA_MODELS` if needed to find the installed library. No provider keys are needed.

```sh
node eval/agent/mixed/run.mjs audit
node eval/agent/mixed/run.mjs both
node eval/agent/cache/run.mjs both
node eval/agent/cache/report.mjs blind
```

These commands collect **300 new scored attempts plus five warmups**. Use a trusted checkout. The local output under ignored `.agent-local/trials/` includes generated answers. Do not share this directory. Review only `cache-review.local.json`, with the agent, cost, arm and repeat hidden. Fill each `checks` field with four binary digits in rubric order. Use 1 for a pass and 0 for a failure. Then run `node eval/agent/cache/report.mjs score` to produce both local numeric reports. The JavaScript grader is limited to trusted synthetic tasks. Do not use it to execute arbitrary submissions.

The initial mixed run used [the original collector](https://github.com/DattaDhebe/agent-prompt-engineer/commit/778ba5874938265720c5ce0536b4a2a3c02a76eb). New Codex runs block background Git transfers. The [version checks](../versions.mjs) permit only the pinned collector updates. For the separate cache comparison both Codex arms use the updated policy. The collector refuses to overwrite existing trials. Sampling, cache behavior and generated answers may vary.
