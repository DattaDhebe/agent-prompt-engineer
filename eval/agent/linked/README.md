# Does supplying a named document reduce the cost of a correct answer?

[Compare all three setups](https://dattadhebe.github.io/ape/agents/#linked) · [Frozen comparison](https://github.com/DattaDhebe/ape/blob/e5e7beb3d91446d4fc49682e5e93633a3b9a5b5e/eval/agent/linked/plan.json) · [Interruption and supplement](SUPPLEMENT.md) · [Anonymous evidence](evidence.json)

**Keep the standard setup.** Neither client met the 30% goal across workloads. The file selector matched just one of the six requests that needed a document. Both clients failed that task in every setup. Two missing charges prevent an overall savings estimate for Standard → Short + file.

## What happened on the selected task?

The [extraction task](exact.json) asked for three typed fields from the earliest eligible row of a CSV. Each client attempted it three times per setup. **All 18 attempts failed.** Fifteen responses could not be parsed as standalone JSON. The other three had the requested fields and types but incorrect values. This breakdown uses a separate [diagnostic](evidence.mjs) on the original replies. It changes no grade.

| Client | Setup | Correct / 3 | Successful lookup sessions | Calls | Tokens | Estimated spend |
| --- | --- | --- | --- | --- | --- | --- |
| Codex | Standard | 0 | 0 | 3 | 16,146 | $0.007097 |
| Codex | Short | 0 | 3 | 11 | 23,858 | $0.011746 |
| Codex | Short + file | 0 | 2 | 7 | 17,230 | $0.014242 |
| Claude Code | Standard | 0 | 3 | 10 | 23,665 | $0.014429 |
| Claude Code | Short | 0 | 3 | 11 | 14,922 | $0.009627 |
| Claude Code | Short + file | 0 | 3 | 9 | 13,955 | $0.010202 |

Short + file made fewer calls and used fewer tokens than Short on this task. At the discounted cache price it cost more in both clients. Five of the six deliveries still included a successful read or search. Without a single correct result, cost per success is undefined.

## Results across the 16 projects

The primary collection stopped after 80 completed sessions and a Claude Code timeout. The [supplement](https://github.com/DattaDhebe/ape/blob/23e5b181cc5687b9cf6012fc08acc5f36a0de647/eval/agent/linked/SUPPLEMENT.md) covered the remaining 207 attempts without rerunning the timed-out repair. One Codex attempt on the same repair later received an invalid tool response without verified final usage.

Both incomplete attempts count as failures. The first two model calls in each had verified charges. **Calls and tokens are known minimums** for Claude Code Standard and Codex Short + file. Their estimated cost per success and primary savings are undefined. The interruption affected repeat 1 in Claude Code and repeat 3 in Codex. All primary workload comparisons are inconclusive under the cache rule. The estimates below show the metered parts, including regressions.

Read the workload columns in order **Standard → Short → Short + file**. Savings and repeat percentages compare Standard with Short + file. Negative savings mean cost increased. A dash means there was no successful task or a charge was missing. Full input uses the same calls without a cache discount.

### Codex

| Setup | Passes / 48 | Calls | Avg. first input | Metered tokens | Cost per pass | Full input |
| --- | --- | --- | --- | --- | --- | --- |
| Standard | 12 | 90 | 5,294 | 502,584 | $0.015125 | $0.044838 |
| Short | 25 | 112 | 1,868 | 244,934 | $0.006476 | $0.011642 |
| Short + file | 18 | 100 | 1,878 | 212,631 | — | — |

| Workload | Passes / 12 | Cost per pass | Savings | Full input | Savings by repeat |
| --- | --- | --- | --- | --- | --- |
| Code | 3 → 5 → 0 | $0.029641 → $0.016115 → — | — | — | — / — / — |
| Extraction | 0 → 9 → 9 | — → $0.003415 → $0.003746 | — | — | — / — / — |
| Classification | 3 → 3 → 3 | $0.011009 → $0.009436 → $0.009295 | 15.6% | 39.6% | -5.9% / 15.1% / 29.4% |
| Writing | 6 → 8 → 6 | $0.004170 → $0.002786 → $0.003494 | 16.2% | 63.6% | 16.0% / 16.3% / 16.4% |

### Claude Code

| Setup | Passes / 48 | Calls | Avg. first input | Metered tokens | Cost per pass | Full input |
| --- | --- | --- | --- | --- | --- | --- |
| Standard | 20 | 109 | 2,045 | 264,830 | — | — |
| Short | 18 | 126 | 1,083 | 176,829 | $0.007311 | $0.012561 |
| Short + file | 19 | 120 | 1,095 | 159,822 | $0.006063 | $0.010411 |

| Workload | Passes / 12 | Cost per pass | Savings | Full input | Savings by repeat |
| --- | --- | --- | --- | --- | --- |
| Code | 4 → 3 → 4 | — → $0.022617 → $0.013210 | — | — | — / 18.9% / -22.4% |
| Extraction | 9 → 3 → 3 | $0.004005 → $0.009359 → $0.009010 | -124.9% | -122.3% | -136.1% / -101.9% / -139.0% |
| Classification | 2 → 3 → 3 | $0.015816 → $0.007443 → $0.007314 | 53.8% | 49.1% | 26.2% / — / 31.5% |
| Writing | 5 → 9 → 9 | $0.004757 → $0.001483 → $0.001487 | 68.7% | 69.7% | 61.6% / 61.8% / 82.0% |

## Which changes mattered?

- **Codex** completed 25 of 48 tasks with Short, up from 12 with Standard. Its estimated cost per success fell 57.2% for this mix. Classification saved only 14.3% with discounted reads. The repair comparison had zero baseline successes in repeat 2 and a 7.2% increase in cost per success in repeat 3. Even the strongest overall result failed the workload checks.
- **Claude Code** dropped from 20 first passes to 18 with Short and 19 with Short + file. Both shorter setups lost all six first passes on self-contained extraction requests. Both gained four writing passes. The file was never delivered on a writing request.
- **Role versus file** matters for interpretation. No file was attached to a repair. The Codex repair count moved from five with Short to zero with Short + file. Generation variation, different cache histories and an interrupted repair limit what can be attributed to enabling file delivery. No attachment effect on repairs can be isolated here.

Across 288 attempts, the meter recorded 657 verified calls, 474,946 fresh input tokens, 1,000,797 cached reads, zero cache writes and 85,887 output tokens. The 286 completed sessions logged 364 tool actions, including 21 unsuccessful actions and zero manual test calls. Hidden grading still ran independently. Three reviewers agreed on all four criteria on 37 of 38 distinct writing responses. The [dashboard](https://dattadhebe.github.io/ape/agents/#linked) breaks down both price schedules, source subsets, repeats and the three pairwise comparisons.

## How to read these results

Each client ran **16 synthetic projects × 3 setups × 3 repeats**. Each of the 18 blocks started with an empty cache and one warm slot. The setups rotated through the first, second and third positions for each client. Project order matched within a repeat and rotated between repeats. The three comparisons reuse the same 288 sessions.

- **Standard** uses the original native role. **Short** replaces it with the [fixed role](../../../profiles/desk.md) in an isolated client home. **Short + file** uses the same short role and supplies at most one approved document. The primary comparison is Standard → Short + file. Standard → Short measures role replacement. Short → Short + file measures enabling the selector, including its misses.
- Each session uses a clean Git project and a fresh home. Codex CLI 0.177.4 and Claude Code 2.1.351 use the same local `qwen3:4b-instruct` model with Ollama 0.40.22. The [transport](transport.mjs) checks the role, original request, project instructions, five tool schemas and reasoning settings. It adapts Codex tool names and the initial developer prefix for local inference.
- Clients can [list, search, read, write one authorized file and run public tests](../checked/tools.mjs). There is no shell or network tool. Each session counts as one attempt with up to eight calls, including internal repairs, capped at 2,048 generated tokens per call. First and eventual pass counts are equal because there are no user retries.
- [Repairs](code.json) require a saved function passing two public and eight hidden tests. [Extraction and classification](exact.json) require exact JSON values and types or a case-sensitive label. [Writing](writing.json) requires a majority on **each** of four criteria from three independent blinded AI reviewers. Identical responses to the same task share votes.
- Half of the tasks in each non-code workload need a file. They require a correct delivered reply plus a successful nonempty read or search, or delivery of the expected document. Tool records omit arguments, so a lookup alone cannot establish which file the agent read. An attachment counts as input on every turn and never as a tool call.
- Exits, limits and incomplete delivery fail. If a stream lacks verified usage, the attempt fails, the cache segment stops, and earlier charges remain. Affected costs per success are undefined. Missing usage disqualifies the affected comparisons.

Cost per success divides all attempt costs by correct completions. Savings equal one minus the ratio of new to previous cost per success. Zero successes leave cost per success undefined. Prices in USD per million tokens are $1 fresh input, $0.10 cached reads, $1.25 cache writes and $4 output. **Full input** reprices the same calls at $1 per million for all input. Both calculations include failures and continuations. The local selector adds no model call. Setup over 200 uses and local tools have no separate provider charge. These estimates exclude hardware and grading. There is no hosted invoice.

A workload needs at least 30% savings, with 50% as a stretch target, and no decline in first passes at either price overall or in any repeat. A first-pass loss on either the self-contained or file-dependent subset also vetoes the workload. The attachment comparisons require a clean independent selection audit and no wrong documents. Evaluate the clients separately. Four tasks per workload on a single local model give limited evidence about other workloads, models or clients.

## Which documents were eligible?

The [first attempt](../named/README.md) selected none of six eligible project files and made two unwanted selections on controls. We stopped before inference. The follow-up uses **new projects and new controls**. We froze its selector and criteria before scoring either set. The [independent audit](../../../test/fixtures/linked-intent.json) found 19 correct selections and 13 misses among 32 intended reads, zero wrong files and no unwanted selections on 48 controls. The project set was harder for the selector. It delivered a document on only one extraction task.

The [selector](../../../profiles/linked-file.mjs) looks for one exact, lowercase document path used as an input. The host must independently approve it for local inference. The experiment uses a copy of the synthetic project files and passes only names and the original request into selection. The expected source, answer and workload are withheld. The [reader](../../../profiles/approved-files.mjs) checks a stable local root, file identity, links, UTF-8, a 1,536-byte limit and some common credential patterns. The adapter provides a snapshot as untrusted user data next to the intact request. No file content enters system instructions.

These checks cannot establish consent or detect every secret. Use only trusted synthetic projects. This experiment remains outside setup and the launcher. It does not route models, revise the answer, change project rules or run automatic checks on save.

## Reproduce the evidence

With Node.js 22 or 24, run these offline checks from the checkout.

```sh
node eval/agent/linked/run.mjs audit
node eval/agent/linked/evidence.mjs verify
node --test test/linked-*.test.mjs test/named-*.test.mjs
```

For a fresh collection use a separate trusted checkout with Git and the pinned clients and Ollama above. Set `OLLAMA_MODELS` to a local store with the [frozen model digest](plan.json) and, if needed, `APE_CLAUDE_BIN` to the matching executable. Review the [project adapter](client.mjs), [tool server](../checked/tools.mjs) and [code grader](../code-grade.mjs) first.

```sh
node eval/agent/linked/run.mjs mock
node eval/agent/linked/run.mjs collect
node eval/agent/linked/evidence.mjs blind
```

The mock checks delivery on the initial request and a tool continuation without inference. Collection resumes only at complete block boundaries. Give each independent reviewer one `linked-review-N.local.json` in `.agent-local/trials/`. Change only `checks` to four digits in rubric order, with 1 for pass and 0 for fail. Run `node eval/agent/linked/evidence.mjs replicate` to produce a private `linked-replication.local.json`. Keep that directory private. Public grades and call counters allow score and cost checks. Independent regrading needs the original responses.

Use `node eval/agent/linked/evidence.mjs diagnose` on your own collection to count syntax, shape and value errors for selected extraction tasks. The published analysis used `--supplement` for private grading and diagnostics to account for the interrupted primary run. Public verification needs no private inputs or flags.
