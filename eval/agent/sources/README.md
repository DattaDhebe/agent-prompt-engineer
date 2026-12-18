# Can one approved file save a tool call?

**Keep automatic attachment off.** Attaching a file helped some reading tasks, but both clients fixed fewer bugs. In Claude Code the cost per correct repair rose to 3.52 times the original estimate, even though the client made about half as many model calls. Neither client qualified for the 30% goal.

[Explore the 192 sessions](https://dattadhebe.github.io/ape/agents/#sources) · [Check the plan](plan.json) · [Compare your own runs](https://dattadhebe.github.io/ape/compare/)

## Results

Each row shows original → attach across **12 attempts per setup** on local Qwen3 4B Instruct. The cost column uses discounted cache reads. The last column reprices all input at the full rate. A dash means zero passes make the cost per correct task or the comparison undefined.

| Client | Workload | First passes | Model calls | USD per correct task | Savings | Full-rate savings |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Codex | Code fixes | 8 → 7 | 48 → 40 | 0.009864 → 0.010289 | −4.3% | 3.4% |
| Codex | Extraction | 0 → 3 | 14 → 13 | — → 0.010764 | — | — |
| Codex | Classification | 0 → 1 | 12 → 13 | — → 0.032607 | — | — |
| Codex | Writing | 0 → 3 | 28 → 21 | — → 0.011842 | — | — |
| Claude Code | Code fixes | 9 → 2 | 47 → 24 | 0.007177 → 0.025237 | −251.6% | −150.7% |
| Claude Code | Extraction | 0 → 0 | 20 → 14 | — → — | — | — |
| Claude Code | Classification | 0 → 6 | 12 → 12 | — → 0.004636 | — | — |
| Claude Code | Writing | 0 → 3 | 24 → 18 | — → 0.009981 | — | — |

**Variation matters.** Codex repair passes by repeat were 3 → 2, 2 → 2 and 3 → 3 out of four. Discounted savings ranged from −36.8% to 9.3%. Claude Code had 3 → 1, 4 → 0 and 2 → 1. Its second repeat has no cost per correct repair. The pooled estimate includes all failed attempts. Every non-code baseline had zero passes, so those savings remain inconclusive.

**Why fewer calls can cost more.** In the nine repair attempts per client where a source was available, Claude Code saved an edit in nine original sessions and three with an attachment. Correct repairs fell from eight to one on that subset. Codex saved edits in all nine sessions on each side, yet correct repairs fell from seven to five. These are descriptive breakdowns. The earlier stopping pattern alone cannot establish a cause.

**What reached the model.** The selector found the intended file on 10 of 16 projects and abstained on six. All 60 attachments matched the expected path and starting bytes. For non-code requests, Codex went from 0 to 7 correct answers out of 36 and Claude Code from 0 to 9. All passed the additional access requirement. The same improvements remain when scoring only the delivered answers. All 46 distinct writing responses had unanimous rubric votes.

The meter counted 360 model calls with 389,123 fresh input tokens, 1,002,785 cache reads, zero cache writes and 41,013 output tokens. The clients attempted 168 tool actions, including 11 unsuccessful actions. Neither invoked the public test tool. The independent grader ran executable checks on saved code. No session hit the call limit or exited early.

## What changed

The [earlier workspace test](../workspace/) found that both clients often skipped the project file. A [filename hint](../locator/) also lost correct repairs. This experiment asks whether delivering one file up front helps. These are new tasks. Compare only the two arms here.

- **Original** keeps the user request and project instructions unchanged.
- **Attach** uses the same starting state and a [local adapter](adapter.mjs). It can add a single owner-approved file as a separate JSON text block in the user message immediately before the original request. The project instructions, tools and user text stay intact. Neither arm uses APE’s installed coding rule. This isolates the effect of the attachment.

The [selector](../../../profiles/source-context.mjs) sees only the request and an explicit list of filenames. It looks for a unique filename or a complete multiword subject. It skips uncertain matches and some requests that restrict file access. It does no repository scan. The [reader](../../../profiles/approved-files.mjs) limits content to 1,536 UTF-8 bytes and rejects links, unexpected paths and some obvious secrets. For this test, all three files in each synthetic project were approved in advance. The answer key is available only for evaluation.

Each attachment comes from a separate local copy of the same starting files. The runner verifies its bytes and reuses that starting snapshot across tool calls, even after a file edit. An edit can make the snapshot stale. With no match the adapter passes the original packet through. The study stops on a delivery mismatch. The installer does not enable this feature.

**Privacy limits.** The reader assumes a trusted, stationary directory. Filename filters cannot prove that a file is safe to share. English matching can also miss a refusal such as “status.csv is off limits.” Text in a user message can still mislead a model. No hooks, project search or automatic file sharing are installed. Keep real project data out of this experiment.

## How to read the results

The [plan frozen before collection](https://github.com/DattaDhebe/ape/blob/d9226ce6394f73e43eab384e09219b58d38f6bbd/eval/agent/sources/plan.json) covers four projects in each workload. Each pair uses an identical task order, client version, local model, reasoning settings and five [MCP tools](../workspace/tools.mjs). Order rotates between repeats. Each 16-task block starts with an empty model cache and one warm slot. Each task starts in a fresh project and client home. The two clients use separate comparisons.

Each session counts as one first attempt. Up to eight provider calls and all intermediate tool actions count toward its cost. There are no second user attempts, so eventual success equals first-pass success. A limit or exit is a failure.

- [Code](code.json) must save the fix and pass two public and eight hidden executable tests.
- [Extraction and classification](exact.json) require a typed JSON match or a case-sensitive label. [Writing](writing.json) requires a majority on each of four criteria from three blinded AI reviewers. Identical responses to one request share a review.
- All three non-code workloads also require a successful nonempty file read, matching search or verified attachment of the correct file. The [grader](report.mjs) separates this requirement from answer correctness. The frozen tool log verifies a nonempty read or search hit, while attachments also require a match to the expected path. A wrong attachment disqualifies that client across the entire study.

**Estimated costs.** The [meter](../workspace/meter.mjs) counts every call including failures. A file is counted once as an attachment per task, but its tokens are included each time the model receives it. Tool outputs are part of input usage. There is no additional tool fee or optimizer inference. Local setup costs $0 across 200 expected tasks. The estimates exclude local hardware and grading.

Prices per million tokens are $1 input, $0.10 cache read, $1.25 cache write and $4 output. The second view reprices all input at $1. Cost per correct task divides total spend by successful tasks. With no successes it is undefined. Savings require comparable costs on both sides. To qualify, each workload and repeat must save at least 30% at both prices while matching or improving first-pass accuracy. Four distinct tasks per workload and one local model give limited evidence about other projects or hosted agents.

## Verify or repeat

From a checkout, verify the [published measurements](evidence.json) offline with Node.js 22 or 24. This recomputes the totals and checks the public grades for consistency. Private answers are needed for independent regrading.

```sh
node eval/agent/sources/run.mjs audit
node eval/agent/sources/evidence.mjs verify
node --test test/sources-evidence.test.mjs test/sources-report.test.mjs
```

To collect a new sample, use a separate evaluation checkout with Git, Codex CLI 0.177.4, Claude Code 2.1.351 and Ollama 0.40.22. Point `OLLAMA_MODELS` at a local store with the exact `qwen3:4b-instruct` digest in [plan.json](plan.json). Set `APE_CLAUDE_BIN` if the Claude executable is outside your path. Review the [tools](../workspace/tools.mjs) and [grader](../code-grade.mjs) first. Run these checks only on the trusted synthetic fixtures.

```sh
node eval/agent/sources/run.mjs mock
node eval/agent/sources/run.mjs collect
node eval/agent/sources/evidence.mjs blind
```

The mock checks native submission, tool dispatch, continuation and attachment delivery without inference. Collection refuses to replace partial runs and resumes only between complete blocks. Keep `.agent-local/trials/` private. Give each of three independent reviewers one `sources-review-N.local.json` form. Change only `checks` to four digits in rubric order, 1 for pass and 0 for fail. In the separate copy, preserve the historical evidence elsewhere before running `node eval/agent/sources/evidence.mjs record`. This creates a new evidence file and refuses to overwrite an existing one. Never publish raw responses, private prompts, tool arguments, reviews or logs.
