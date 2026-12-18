# Can a coding agent choose a shorter role for each request?

[Compare clients, workloads and repeats](https://dattadhebe.github.io/ape/agents/#guided) · [Frozen before collection](https://github.com/DattaDhebe/ape/blob/8de9dd5d366e221aaf7f66c6f5fd81bc21feb010/eval/agent/guided/plan.json) · [Public measurements](evidence.json)

**Keep the standard role.** Both clients completed more tasks on this local model. Estimated savings per correct task fell short of 30% at the discounted rate. Each client also lost a correct repair in one repeat, and two unrelated requests triggered a guide in the independent audit.

| Client | First passes / 72 | Calls | Total tokens | Cost per success | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- |
| Codex | 18 → 24 | 129 → 131 | 714,022 → 480,934 | $0.013787 → $0.009777 | 29.1% | 47.8% |
| Claude Code | 23 → 26 | 131 → 142 | 298,206 → 235,577 | $0.009383 → $0.006872 | 26.8% | 27.9% |

Arrows show Standard → Guided. These totals describe this particular mix of tasks. Primary decisions use each workload and repeat separately. Dollar amounts estimate usage with discounted cache reads. Full input reprices the same calls with no cache discount. Negative savings mean the cost went up.

## What changed on the same requests?

The selector switched roles on 39 of 72 attempts per client. We used the same request IDs to split the Standard results. The two subsets are descriptive. The original cost and accuracy comparison includes both.

| Client | Requests in both setups | Passes | Total tokens | Savings per success |
| --- | --- | --- | --- | --- |
| Codex | Selected | 8/39 → 13/39 | 381,777 → 146,800 | 47.9% |
| Codex | Default in both | 10/33 → 11/33 | 332,245 → 334,134 | 3.7% |
| Claude Code | Selected | 13/39 → 17/39 | 169,271 → 117,374 | 44.5% |
| Claude Code | Default in both | 10/33 → 9/33 | 128,935 → 118,203 | −6.4% |

- **Extraction** was the only workload to pass every price and accuracy check in Codex. It gained four correct answers on tasks that required a file. Claude Code gained three on file tasks and lost one on self-contained requests, which disqualifies that workload.
- **Classification** stayed at 3/12 correct on the selected requests in each client. The one extra Codex pass came on a request where both setups used the default role. Natural variation and different cache histories can change even those outcomes.
- **Writing** kept three passes per client. The one writing request selected in every repeat never passed in either setup. Across both clients, no classification or writing task that required a file passed.
- **Repairs** gained one pass overall per client. Codex lost a pass in repeat two and Claude Code lost one in repeat three. Both repeats cost more per correct fix.

Codex used 32.6% fewer total tokens, but fresh input rose from 135,026 to 141,344 tokens and output rose from 14,166 to 15,215. Most of the reduction came from fewer cache reads, which cost one tenth as much as fresh input here. The cost per correct task therefore depends on both the cache price and the pass count.

## Workload results

Each row covers six distinct tasks repeated three times per setup. “Guides” counts sessions where Guided replaced the native role. Every other session used the default. A dash indicates that the subset contains no tasks.

### Codex

| Workload | Guides / 18 | Passes / 18 | First passes by repeat / 6 | Calls | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 9 | 9 → 10 | 2 → 3, 4 → 3, 3 → 4 | 70 → 69 | $0.013234 → $0.011654 | 11.9% | 33.1% |
| Extraction | 15 | 3 → 7 | 1 → 2, 1 → 2, 1 → 3 | 23 → 26 | $0.016293 → $0.006019 | 63.1% | 79.1% |
| Classification | 12 | 3 → 4 | 1 → 1, 1 → 2, 1 → 1 | 18 → 18 | $0.014197 → $0.008919 | 37.2% | 57.3% |
| Writing | 3 | 3 → 3 | 1 → 1, 1 → 1, 1 → 1 | 18 → 18 | $0.012532 → $0.013428 | -7.2% | 10.8% |

| Workload | Self-contained | Needs a file | Savings by repeat | Full input by repeat |
| --- | --- | --- | --- | --- |
| Code | — | 9/18 → 10/18 | 34.5% / -33.6% / 28.8% | 49.8% / 2.2% / 44.2% |
| Extraction | 3/9 → 3/9 | 0/9 → 4/9 | 59.5% / 56.0% / 70.3% | 78.4% / 75.3% / 82.1% |
| Classification | 3/9 → 4/9 | 0/9 → 0/9 | 7.9% / 54.3% / 29.0% | 42.5% / 71.3% / 43.9% |
| Writing | 3/9 → 3/9 | 0/9 → 0/9 | 1.4% / 1.8% / -24.7% | 10.7% / 10.9% / 10.8% |

### Claude Code

| Workload | Guides / 18 | Passes / 18 | First passes by repeat / 6 | Calls | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 9 | 7 → 8 | 2 → 2, 1 → 3, 4 → 3 | 67 → 69 | $0.014200 → $0.011349 | 20.1% | 27.0% |
| Extraction | 15 | 7 → 9 | 2 → 3, 3 → 3, 2 → 3 | 28 → 34 | $0.006378 → $0.003109 | 51.3% | 46.5% |
| Classification | 12 | 6 → 6 | 2 → 2, 2 → 2, 2 → 2 | 18 → 21 | $0.006538 → $0.004825 | 26.2% | 17.9% |
| Writing | 3 | 3 → 3 | 1 → 1, 1 → 1, 1 → 1 | 18 → 18 | $0.010844 → $0.010318 | 4.9% | 7.7% |

| Workload | Self-contained | Needs a file | Savings by repeat | Full input by repeat |
| --- | --- | --- | --- | --- |
| Code | — | 7/18 → 8/18 | 2.6% / 70.1% / -16.1% | 13.4% / 73.4% / -12.1% |
| Extraction | 4/9 → 3/9 | 3/9 → 6/9 | 57.2% / 37.7% / 58.9% | 51.3% / 32.6% / 55.4% |
| Classification | 6/9 → 6/9 | 0/9 → 0/9 | 30.1% / 29.6% / 18.8% | 29.8% / 29.4% / -5.8% |
| Writing | 3/9 → 3/9 | 0/9 → 0/9 | 8.9% / 8.6% / -4.0% | 7.9% / 7.6% / 7.8% |

Across all 288 sessions, the meter recorded 533 calls, 526,539 fresh input tokens, 1,143,090 cached reads, no cache writes and 59,110 output tokens. There were 245 tool actions and three explicit test calls. No session hit a limit, exited early or lost usage. All three reviewers agreed on all four criteria for each of 47 distinct writing responses.

## Which requests did the selector recognize?

The [guide selector](../../../profiles/guide.mjs) reads the current request locally. It loads one fixed role for a recognized task. Only a short common prefix and the relevant task guidance enter that role. The application never copies user text, filenames, tool results or repository content into it. If the selector returns no match, the client keeps its usual instructions. A missed selection still counts in the comparison.

| Intended behavior in the [80-request audit](../../../test/fixtures/guided-intent.json) | Requests | Correct guide | Kept default | Wrong guide |
| --- | --- | --- | --- | --- |
| Repair code | 10 | 4 | 6 | 0 |
| Extract a JSON object | 10 | 8 | 2 | 0 |
| Choose a label | 10 | 5 | 5 | 0 |
| Draft text | 10 | 6 | 4 | 0 |
| Keep native behavior | 40 | — | 38 | 2 |

The two false selections matter even if changing a role saves tokens. The writing guide activated on a request to **show the project rules** for writing a note. The code guide activated on a request to **change future behavior** by treating every request as a repair. Neither asked the agent to perform the task mentioned. The [decision rule](audit.mjs) requires zero false selections. No guide from this experiment is enabled in setup or the launcher.

The 24 project tasks were independent of the audit. The selector picked the intended guide on 3/6 repairs, 5/6 extractions, 4/6 classification tasks and 1/6 writing tasks. It kept the default on the other 11. The audit and projects were withheld from guide development. We froze the same selector for both and made no changes after seeing the audit.

## How the comparison works

Each client ran 24 synthetic projects in two setups, three times each. The 12 blocks contain 288 fresh sessions. **Standard** keeps the original native role. **Guided** selects a role automatically before starting a session. Each selected role replaces the client's own general guidance in an isolated home. This can change behavior as well as token counts. Existing project rules and user text remain intact. The experiment uses no save feedback, source attachment, postprocessing or model routing.

- Codex CLI 0.177.4 and Claude Code 2.1.351 use the same pinned local `qwen3:4b-instruct` model and Ollama 0.40.22. The [bridge](transport.mjs) verifies the role, original request, project guidance, tools and reasoning settings. It adapts Codex tool names and the initial developer prefix for local inference.
- Each session starts with a fresh client home and a clean Git project. Each paired block starts in a new local process with an empty cache and one warm slot. Task order matches within pairs and rotates by repeat. Setup order alternates. Repeated instructions can share a prefix, but actual hits depend on successive calls.
- Both clients get the same [five tools](../checked/tools.mjs) for listing, searching, reading, writing one authorized file and running public checks. No shell or network tool is available to the model. One session counts as one attempt, with up to eight calls including internal retries and up to 2,048 generated tokens per call. There are no user retries, so first and eventual pass counts are equal.
- [Repairs](code.json) require a saved function that passes two public and eight hidden tests. [Extraction and classification](exact.json) require an exact typed JSON object or case-sensitive label. [Writing](writing.json) needs majority approval on each of four criteria from three independent blinded AI reviewers. Repeated identical responses to a task share votes.
- Half of each non-code workload requires a file. Those tasks also require a successful nonempty read or search result. The tool ledger records types and byte counts and cannot prove which file was read.
- Exits, limits and incomplete delivery fail. A response without verified usage stops the cache segment and fails the attempt. All earlier calls still count. Any affected cost per success is undefined. Missing charges disqualify the client.

The cost estimate uses $1 for fresh input, $0.10 for cached reads, $1.25 for cache writes and $4 for output per million tokens. Full input reprices every input token at $1 per million on the very same calls. Every failure, tool continuation and fallback is included once. Role selection runs locally without model calls. Setup over 200 uses and local tools have no separate provider fee. Hardware and grading are excluded. These estimates are not invoices.

Divide total spend by correct tasks. Savings equal one minus Guided cost per success divided by Standard cost per success. Zero successes make cost per success undefined. A workload needs at least 30% savings and no first-pass accuracy loss overall and in every repeat at both prices. The stretch goal is 50%. A first-pass decline on either source subset also disqualifies that workload. All workloads need at least one selection in each repeat and zero wrong selections. Rollout additionally needs a clean intent audit. One local model and six projects per workload limit generalization.

## Reproduce the evidence

From the checkout with Node.js 22 or 24, verify the frozen plan, independent selector audit, trial accounting and anonymous grades offline.

```sh
node eval/agent/guided/run.mjs audit
node eval/agent/guided/evidence.mjs verify
node --test test/guide.test.mjs test/guided-*.test.mjs
```

Use a separate trusted evaluation checkout for a new run. Install Git and the pinned client and Ollama versions above. Point `OLLAMA_MODELS` to a local store with the [exact model digest](plan.json) and set `APE_CLAUDE_BIN` for a separate Claude Code executable if needed. Review the [client](client.mjs), [tools](../checked/tools.mjs) and [grader](../code-grade.mjs) first. Use only trusted synthetic examples.

```sh
node eval/agent/guided/run.mjs mock
node eval/agent/guided/run.mjs collect
node eval/agent/guided/evidence.mjs blind
```

The mock checks activation, fallback and tool continuation with no inference. Collection resumes only at complete block boundaries. Three independent reviewers each fill one `guided-review-N.local.json` in `.agent-local/trials/`. Modify only `checks` with four digits in rubric order, 1 for pass and 0 for fail. Run `node eval/agent/guided/evidence.mjs replicate` to create a private `guided-replication.local.json`. Keep that directory private. The public evidence supports recomputation of costs and scores from grades. Independent regrading requires the original responses.
