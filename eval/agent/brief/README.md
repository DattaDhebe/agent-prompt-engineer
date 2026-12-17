# Do shorter agent instructions reduce the cost of a correct answer?

[Explore results and try the selector](https://dattadhebe.github.io/agent-prompt-engineer/agents/#brief) · [Frozen plan](plan.json) · [384 attempts, 12 warmups and reviewer votes](results.json)

**Only Codex code repairs met all checks in this experiment.** First passes rose from 5 to 12 out of 24, and estimated cost per correct repair fell 62.5% with discounted cache reads and 74.4% at full input prices. Half the candidate repairs still failed. All other comparisons missed at least one condition. The regular launcher keeps its default role.

## First attempts and cost per correct answer

Each pair shows original → experiment. There were eight tasks per workload, repeated three times. Each task had one attempt, so first and eventual pass counts match. The cost column assumes cached reads cost 10% of fresh input. The last two price columns show the change in estimated cost per success, including failures and setup.

| Client and task | Passes by repeat | Passes out of 24 | Cost per success | Discounted | Full price | Decision |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Codex code fixes | 1→5, 2→3, 2→4 | 5→12 | $0.012913 → $0.004844 | −62.5% | −74.4% | Passed in this study |
| Codex extraction | 6→6, 7→5, 4→6 | 17→17 | $0.003077 → $0.002858 | −7.1% | −40.0% | Inconclusive, two passes lost in repeat 2 |
| Codex classification | 3→3, 4→4, 3→3 | 10→10 | $0.004926 → $0.004683 | −4.9% | −24.6% | Below 30% |
| Codex writing | 0→1, 0→1, 1→1 | 1→3 | $0.056973 → $0.018196 | −68.1% | −72.0% | Inconclusive, two repeats with undefined costs |
| Claude Code fixes | 5→4, 3→4, 3→5 | 11→13 | $0.004565 → $0.002766 | −39.4% | −39.2% | Inconclusive, one pass lost in repeat 1 |
| Claude Code extraction | 4→4, 4→4, 4→4 | 12→12 | $0.003510 → $0.002265 | −35.5% | −35.1% | Failed the language check |
| Claude Code classification | 3→3, 3→3, 3→3 | 9→9 | $0.004365 → $0.003372 | −22.7% | −22.5% | Below 30% |
| Claude Code writing | 3→0, 0→1, 2→2 | 5→3 | $0.008876 → $0.012924 | +45.6% | +45.8% | Inconclusive, lower accuracy and two undefined comparisons |

**How much of the code improvement came from selected requests?** The selector activated on five of eight code fixes, 15 attempts per client. Codex gained six passes on selected requests and one on an unchanged request. It lost none. Its discounted cost per correct answer fell 82.6%, 38.3% and 54.6% across repeats. In Claude Code, selected requests gained four and lost one. Unchanged requests lost another. A gain on unchanged requests cannot be credited to the new role.

The [independent repair follow-up](../solo/README.md) tested a different sequence of cache hits on new cases. The candidate warmup timed out before any paired results were available. A separate language check caught two selection mistakes. Keep the original role. The mixed study also cannot predict performance in a working project or on hosted models.

The automatic formatter removed 30 JSON fences across both clients and setups. One of those replies still contained a wrong answer. Three independent blinded AI reviewers agreed unanimously on 367 of 376 individual criteria and on all four criteria for 86 of the 94 distinct writing answers.

## What the model processed

Trial token totals include all 96 attempts per setup, with warmups listed separately. No cache writes, retries, paid tools or interrupted attempts occurred.

| Client and setup | Fresh input | Cache reads | Output | Trial tokens | Discounted trial spend | All three warmups |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex original | 157,527 | 351,845 | 6,969 | 516,341 | $0.220587 | $0.015714 |
| Codex experimental | 164,712 | 188,826 | 5,505 | 359,043 | $0.205615 | $0.015713 |
| Claude Code original | 156,288 | 2,064 | 4,684 | 163,036 | $0.175230 | $0.004750 |
| Claude Code experimental | 111,426 | 2,064 | 4,966 | 118,456 | $0.131496 | $0.004746 |

Codex trial tokens fell 30.5%, but fresh input rose and discounted trial spending fell just 6.8%. Claude Code trial tokens fell 27.3% and discounted trial spending fell 25.0%. Trial spending excludes warmups and does not account for correctness.

Two separate development checks used eight local calls before collection, including two warmups. They tested the native role options and verified the selected role on an addition example. Codex used 14,039 fresh input, 6 cached input and 57 output tokens. Claude Code used 4,326 fresh input, 21 cached input and 51 output tokens. Users do not run these development checks as setup.

## What changed in the local clients?

The experiment uses each client's own customization option in a fresh temporary home. A [local selector](../../../profiles/standalone.mjs) checks whether a request looks like a single independent task. If so, the client loads a short read-only role and [one task-specific check](../../../profiles/brief.mjs). No user text enters that role. All other requests go to the regular local client. Both setups preserve the project guide, question, model, tools and automatic JSON delivery. The launcher cannot inspect source files or edit a working tree.

- **Codex CLI 0.177.4** uses [model_instructions_file](https://learn.chatgpt.com/docs/config-file/config-reference) to replace its built-in role. The local adapter still renders the three developer sections for Qwen.
- **Claude Code 2.1.351** uses [--system-prompt-file](https://code.claude.com/docs/en/cli-reference#system-prompt-flags) and keeps the attribution header. It also drops a Git status reminder and adds a newline after the project reminder. That means the Claude comparison measures both native changes together. These tasks supply all relevant material in the user request and use an empty project with installed rules. The result cannot establish performance on work that depends on the state of a repository.

We verified instruction loading, the original user message, role, tool definitions, model and client at collection time. A [separate check](parity.mjs) compared complete messages on four development requests in each client, excluding the designated role, transport identifiers and metadata. It used a fresh empty home at the same path for each pair. The other Codex fields matched. All four Claude pairs showed the two differences described above. The mock server rejects each call before inference. This extra check covers eight pairs of development requests. It cannot attest to every field of every historical packet.

## Selection mistakes and skipped requests

The [initial selector](https://github.com/DattaDhebe/agent-prompt-engineer/commit/cfc1f74f4eeb2c6edacda9c70c704f828d3d31b3) incorrectly selected four of 24 ambiguous or unrelated requests, including a quote and a second deliverable. We rejected it before any benchmark inference. Those 48 language checks became development examples. We added an abstention rule and [froze the amended protocol](https://github.com/DattaDhebe/agent-prompt-engineer/commit/8bcd2aacbc36b0b9b4a54fa1e12f46f04851f00b) with a [new language test](../../../test/fixtures/standalone-intent.json). The selector author saw selection counts on the main tasks before the amendment. The author did not see their wording, answers or grades. All 32 tasks, grading rules and prices stayed fixed.

| Role | Recognized on new language test | Wrong selections among 64 other requests | Selected on the 8 measured tasks |
| --- | ---: | ---: | ---: |
| Code fixes | 8/8 | 0 | 5 |
| Extraction | 6/8 | 1 | 5 |
| Classification | 5/8 | 0 | 3 |
| Writing | 7/8 | 0 | 2 |

One request asks for fields from a receipt the user will send later. The selector chose extraction despite the missing data. That mistake disqualifies the extraction role. No main task was sent to a different role. The 17 skipped tasks in each repeat still count. Separating the changed and unchanged requests in the dashboard helps show how sampling and the order of cache hits can change results even on unchanged prompts.

## Evaluation design

[Code](code.json) requires every executable test to pass, with 76 checks across eight functions. [Extraction and classification](exact.json) require one exact JSON object or one exact label. Each [open-ended answer](writing.json) must satisfy four criteria. Three independent AI reviewers see only the synthetic task, rubric and response in a shuffled order determined by a digest. They score each criterion separately, without the setup, client, price or repeat. A criterion needs two votes. Duplicate responses to the same task share one review. Subjective judgments and the small number of distinct tasks limit generalization.

Both clients used the same local `qwen2.5-coder:7b` on Ollama 0.40.22. The [base plan](../plan.json) pins the digest. We kept default reasoning settings, a 12,288-token context, one inference lane and the same temporary Git root. Each setup started each repeat with an empty model cache, one warmup and 32 distinct tasks. Client homes were fresh with randomized paths. We rotated task and workload order together and reversed client and setup order in the middle repeat. No answer reuse or paid API calls.

The model issued no bill. We estimated USD per million tokens at $1 for fresh input, $4 for output, $0.10 for reads and $1.25 for writes. The second price check charges all input at $1 on the same calls. Each workload projects 200 tasks. Multiply the average spend per task including failures by 200, add one warmup and divide by the projected successes. The pooled comparison uses the mean of three measured warmup costs. Each repeat uses its own warmup. Zero successes leave this cost undefined. Hardware, power, development and reviewer time are outside these projections.

Each role needs 30% lower cost per correct answer, no first-attempt decline overall and in each repeat at both prices, and no false selection. Undefined costs or inconsistent decisions are inconclusive. A pass for one client and workload cannot qualify the other roles or an unrestricted launcher.

## Reproduce the checks

From a checkout with Node.js 22 or 24, verify the schedules, selections and grades, recalculate the two prices and compare changed and unchanged requests offline.

```sh
node eval/agent/brief/run.mjs audit
node eval/agent/brief/report.mjs verify
node eval/agent/brief/breakdown.mjs
node --test test/brief.test.mjs test/brief-results.test.mjs test/agent-results.test.mjs
```

With the pinned native clients and Git, `node eval/agent/brief/parity.mjs` performs the separate loopback check without calling a model. For a fresh collection, install the [same local prerequisites](../prefix/README.md#collect-new-observations) in a clean trusted checkout. Set `APE_CLAUDE_BIN` if the native executable is outside PATH.

```sh
node eval/agent/brief/run.mjs collect
node eval/agent/brief/report.mjs blind
```

Give each independent reviewer just one of the three `brief-review-N.local.json` forms under `.agent-local/trials/`. Fill only `checks` in rubric order, using 1 for pass and 0 for fail. Run `node eval/agent/brief/report.mjs score` to create `brief-results.local.json`. Collection skips completed blocks and refuses to overwrite incomplete ones. Preserve and account for any interruption. The restricted code grader is for synthetic test cases only. Use an external sandbox for untrusted submissions.

Keep all working files private. The public record contains identifiers, roles, usage, grades and anonymous votes. Verifying the calculations does not require generated answers. Regrading the answers requires a new collection, and samples can vary.
