# Can shorter instructions save money without losing correct work?

**Keep the standard role.** In this local test, only Claude Code repairs cleared the 30% target in all four repeats at both prices. The experiment lost four correct Claude Code writing responses. Both clients used a writing guide for an extraction request. Neither client qualified across all workloads.

[Compare the four repeats](https://dattadhebe.github.io/ape/agents/#steady) · [View the public measurements](evidence.json) · [Read the plan](plan.json)

## Results across the 24 projects

Each setup ran each project four times per client. Counts are first passes out of 96 attempts per setup. The estimates below use discounted cache reads. The last column reprices the same calls with all input at the fresh rate.

| Client | First passes | Accuracy | Total tokens | Total spend | Cost per pass | Savings per pass | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Codex | 25 → 35 | 26.0% → 36.5% | 925,188 → 657,395 | $0.194787 → $0.186078 | $0.007791 → $0.005317 | 31.8% | 48.5% |
| Claude Code | 39 → 40 | 40.6% → 41.7% | 418,927 → 348,088 | $0.292768 → $0.256688 | $0.007507 → $0.006417 | 14.5% | 16.7% |

The mix hides important differences. Codex consumed 28.9% fewer tokens, but fresh input rose from 35,423 to 62,482 tokens. At a 90% discount on cache reads that cut total estimated spend by only 4.5%. Most of the improvement per success came from passing more tasks. Claude Code consumed 16.9% fewer tokens yet solved only one extra task across the mix.

## Results by workload

Read arrows as Standard → Steady. Each pair in the repeat column represents six attempts per setup. Guide counts include mistaken selections. Costs are USD estimates at the discounted rate. Negative savings mean an increase in estimated cost per correct result. A dash means the subset had no tasks.

### Codex

| Workload | Guides / 24 | Passes / 24 | First passes by repeat / 6 | Calls | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 12 | 13 → 15 | 4 → 4, 2 → 4, 4 → 3, 3 → 4 | 95 → 95 | $0.009602 → $0.007287 | 24.1% | 39.0% |
| Extraction | 12 | 4 → 8 | 1 → 2, 1 → 2, 1 → 2, 1 → 2 | 24 → 24 | $0.006416 → $0.002942 | 54.1% | 66.0% |
| Classification | 8 | 4 → 8 | 1 → 2, 1 → 2, 1 → 2, 1 → 2 | 24 → 24 | $0.005572 → $0.003680 | 34.0% | 61.0% |
| Writing | 8 | 4 → 4 | 1 → 1, 1 → 1, 1 → 1, 1 → 1 | 24 → 24 | $0.005501 → $0.005950 | -8.2% | 21.5% |

| Workload | Self-contained | Needs a file | Savings by repeat | Full input by repeat |
| --- | --- | --- | --- | --- |
| Code | — | 13/24 → 15/24 | 6.5% / 58.3% / -16.1% / 35.7% | 25.9% / 66.8% / 5.7% / 47.2% |
| Extraction | 4/12 → 8/12 | 0/12 → 0/12 | 48.2% / 63.8% / 48.2% / 47.8% | 66.1% / 65.8% / 66.1% / 66.0% |
| Classification | 4/12 → 8/12 | 0/12 → 0/12 | 43.9% / -14.0% / 47.2% / 43.1% | 61.1% / 60.8% / 61.2% / 61.0% |
| Writing | 4/12 → 4/12 | 0/12 → 0/12 | -19.0% / 16.2% / -18.9% / -9.5% | 21.4% / 21.5% / 21.5% / 21.5% |

### Claude Code

| Workload | Guides / 24 | Passes / 24 | First passes by repeat / 6 | Calls | Cost per pass | Savings | Full input |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Code | 12 | 7 → 12 | 1 → 3, 2 → 3, 2 → 3, 2 → 3 | 96 → 100 | $0.018682 → $0.009732 | 47.9% | 50.4% |
| Extraction | 12 | 12 → 12 | 3 → 3, 3 → 3, 3 → 3, 3 → 3 | 40 → 40 | $0.005068 → $0.004483 | 11.5% | 12.0% |
| Classification | 8 | 12 → 12 | 3 → 3, 3 → 3, 3 → 3, 3 → 3 | 24 → 24 | $0.004295 → $0.003608 | 16.0% | 15.9% |
| Writing | 8 | 8 → 4 | 2 → 1, 2 → 1, 2 → 1, 2 → 1 | 24 → 24 | $0.006205 → $0.010704 | -72.5% | -67.7% |

| Workload | Self-contained | Needs a file | Savings by repeat | Full input by repeat |
| --- | --- | --- | --- | --- |
| Code | — | 7/24 → 12/24 | 69.8% / 40.8% / 40.8% / 40.8% | 71.5% / 43.5% / 43.5% / 43.5% |
| Extraction | 8/12 → 8/12 | 4/12 → 4/12 | 8.7% / 9.3% / 8.7% / 18.6% | 11.6% / 12.0% / 11.6% / 12.6% |
| Classification | 12/12 → 12/12 | 0/12 → 0/12 | 16.0% / 16.0% / 16.0% / 16.0% | 15.9% / 15.9% / 15.9% / 15.9% |
| Writing | 8/12 → 4/12 | 0/12 → 0/12 | -67.4% / -67.4% / -67.4% / -89.8% | -67.7% / -67.7% / -67.7% / -67.7% |

### What passed and what failed

- **Claude Code repairs** rose from 7 to 12 first passes in 24 attempts. Four of the five additional passes came from a single project, `steady-code-03`. The estimated savings ranged from 40.8% to 69.8% with discounted reads. The workload cleared 30% but missed the 50% stretch target across repeats.
- **Codex repairs** lost one first pass in repeat three. Codex classification cost 14.0% more per success in repeat two despite a 34.0% drop overall. Both results are inconclusive across repeats.
- **Extraction** is inconclusive on both clients. A writing guide was selected for `steady-extraction-02` in every repeat. The request described an earlier draft but asked for JSON. Both setups answered it correctly every time. The mistake still disqualifies the workload. Cleanup changed zero replies, so every cost and score is identical before and after that step.
- **Writing** lost one Claude Code pass per repeat on `steady-writing-03`. Codex stayed at four passes and spent 8.2% more per pass with discounted reads. The reviewers agreed on all four criteria for 18 of 19 distinct writing responses. The remaining response used majority votes by criterion.
- **Use of files** remained a major limitation. Across each arm’s 36 non-code attempts that needed a file, Codex missed all 36 lookups and Claude Code missed 28. Neither selected a guide on any of these projects. No direct conclusion about the file-reading instruction is possible.

### How often did the guide activate?

On the [separate selection audit](../../../test/fixtures/steady-intent.json), the selector chose the correct guide on 7/12 code requests, 9/12 extraction requests, 9/12 classification requests and 7/12 writing requests. It left 16 requests and all 48 controls alone. No audit request received the wrong guide.

On the actual projects the selector activated for 10 of 24 requests, including the mistake above. On the same 40 attempts per arm where it selected a guide, Codex rose from 13 to 24 passes and Claude Code rose from 23 to 24. On the remaining 56 attempts, Codex fell from 12 to 11 and Claude Code stayed at 16. Both setups used the default role on these fallback requests. Generation and cache history can still vary.

All 384 attempts finished with complete usage. Across 706 calls there were 456,662 fresh input tokens, 1,820,022 cache reads, no cache writes and 72,914 output tokens. The agents made 112 file listings, 112 reads, 94 writes, four checks and no searches. Claude Code made all four checks in the experimental arm. The independent grader tested saved repairs regardless of whether the agent ran checks.

## What changed

Standard keeps the native system role. The [selector](../../../profiles/steady.mjs) sees only the current request. A recognized request gets a short role with a common opening and one task-specific ending. For example, the repair guide asks the client to save the edit and run a check next. For a named data file, the guide asks the client to read it. An unmatched request keeps the default role and still counts in the experimental arm. No user text or file data enters the role. This test replaces a native role in a disposable local environment. The project installer leaves it off.

For an explicit JSON-only request with two to twelve named primitive fields, the [delivery check](../../../profiles/answer-object.mjs) can remove a single recognized heading or Markdown fence. It keeps the exact bytes of one final object with the requested keys and types. Extra prose, duplicate keys, unknown types and caveats leave the reply unchanged. The check cannot establish factual correctness. It runs locally on completed experimental text replies before scoring. The public report also reconstructs scores without cleanup at the same charges.

## How we measured

- The [frozen plan](https://github.com/DattaDhebe/ape/blob/f80414b8ebb954cc487824d1b35164b040b65dc1/eval/agent/steady/plan.json) covers six new projects per workload, four repeats, two clients and two setups. The numeric repeat count was corrected to four before the audit or any inference. Selection and delivery development used separate examples. The 96-request audit and 24 measured projects were held out.
- Codex CLI 0.177.4 and Claude Code 2.1.351 used Qwen3 4B Instruct through Ollama 0.40.22. Both arms requested temperature zero. That setting does not guarantee identical outputs. Both had the same 16,384-token context, 2,048-token output cap per call, reasoning settings, project rules and five local tools. Each session had a new home and clean synthetic Git project under the same temporary path.
- In a [scripted preflight](mock.mjs), each client saved a broken edit, saw the test fail, repaired it and passed the check. We ran this twice per setup. The [input check](stability.mjs) compared the first packets of the two development sessions, excluding top-level session metadata, the prompt cache key and Codex input IDs. This checks the initial requests on the probe. It does not guarantee a cache hit or identical inputs on later tool calls.
- Each block of 24 sessions started a new local server with a cold cache and one warm slot. Client and setup order alternated. Matched arms used the same project order. Each workload started cold once. The results show run-to-run variation on the same six projects per workload.
- One session is one attempt with up to eight model calls. Internal repairs count toward that attempt. There are no external retries, so eventual and first-attempt accuracy coincide. A limit, client exit or missing delivery fails. An unverified call fails its attempt and interrupts the cache history. The scorer keeps prior charges, withholds affected savings and disqualifies the client.
- A repair must save the working function and pass two public and eight hidden tests. Extraction requires an exact typed object. Classification requires the exact label and case. Three independent AI reviewers grade each distinct writing response without seeing the setup. All four rubric criteria must pass by majority. Half of each non-code workload also requires a successful nonempty read or search. The recorded tool types and byte counts cannot prove which file was read.

### Costs and decision

The illustrative rates per million tokens are $1 for fresh input, $0.10 for cache reads, $1.25 for cache writes and $4 for output. Full input reprices all input at $1 on the same calls. Every metered model call counts once, including failed sessions, fallback work and tool turns. Setup at 200 uses, local selection, formatting and tools have zero separate provider fees. Hardware and grading are excluded. These estimates do not measure a hosted bill.

Divide all attempt costs by correctly completed tasks. Savings equal one minus the experimental cost per success divided by the standard cost per success. Zero successes leave cost per success undefined. A workload needs at least 30% savings, with 50% as the stretch target, and no first-pass loss at both prices overall and in every repeat. A decline in either the self-contained or file-dependent subset also vetoes that workload. The guide must activate on at least one task in each workload in each repeat with no wrong selections. The independent intent audit must also pass. One local model and a small synthetic workload cannot justify enabling a different role for other models or client versions.

## Reproduce the comparison

Run from the repository root with Node.js 22 or 24. The first two commands need no client, model, network or private log.

```sh
node eval/agent/steady/run.mjs audit
node eval/agent/steady/evidence.mjs verify
```

To run independent trials, use the exact client versions, local model digest and runtime in [plan.json](plan.json). Use an isolated checkout and Git. The mock starts real clients against a scripted server. Collection uses local inference. Existing complete blocks are preserved. A partial block stops collection.

```sh
node eval/agent/steady/run.mjs mock
node eval/agent/steady/run.mjs collect
node eval/agent/steady/evidence.mjs blind
```

Give one `steady-review-N.local.json` file in `.agent-local/trials/` to each of three independent reviewers. Each sets only `checks` to four digits in rubric order, 1 for pass and 0 for fail. Run `node eval/agent/steady/evidence.mjs replicate` to write `steady-replication.local.json` privately. Keep that directory private. [Public evidence](evidence.json) contains counters, tool activity, grades and anonymized votes. It supports cost and accuracy calculations. Regrading or checking response bytes requires the local records.
