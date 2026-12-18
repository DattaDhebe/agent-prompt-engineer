# APE in a working project

Does a coding agent use fewer tokens per correct task when the project has APE installed? This experiment runs the [public setup command](../../../README.md#get-started-with-any-coding-agent) in fresh Git projects and compares it with the same projects before setup.

**Keep the standard setup if your goal is lower costs.** Neither client reached the [30% target](../../../GOAL.md). The rule led to more saved edits in this sample. Both clients used more tokens overall. [Filter the recorded results by client, price, workload and repeat](https://dattadhebe.github.io/ape/agents/#workspace).

## Recorded results

Each cell compares standard → APE on the same four projects repeated three times. Prices below discount cache reads. Trial spend includes every attempt. A dash means no correct answer, so cost per success is undefined.

| Client | Workload | Passes / 12 | Model calls | Trial spend | Cost per success |
| --- | --- | ---: | ---: | ---: | ---: |
| Codex | Code | 3 → 4 | 30 → 42 | $0.053111 → $0.067760 | $0.017704 → $0.016940 |
| Codex | Extraction | 0 → 0 | 12 → 12 | $0.029804 → $0.031638 | — |
| Codex | Classification | 0 → 0 | 12 → 12 | $0.028973 → $0.030397 | — |
| Codex | Writing | 0 → 0 | 12 → 12 | $0.025198 → $0.026367 | — |
| Claude Code | Code | 5 → 5 | 48 → 51 | $0.057747 → $0.066671 | $0.011549 → $0.013334 |
| Claude Code | Extraction | 0 → 0 | 12 → 12 | $0.022079 → $0.023641 | — |
| Claude Code | Classification | 0 → 0 | 12 → 12 | $0.023504 → $0.024668 | — |
| Claude Code | Writing | 0 → 0 | 12 → 12 | $0.024092 → $0.025364 | — |

### Why the first repeat was misleading

In repeat one, both clients passed one additional repair with APE. The apparent savings did not hold. Negative savings mean higher cost per correct repair. Each repeat has four repair attempts per setup.

| Client | Passes by repeat | Savings by repeat with cache | Pooled with cache | Pooled at full input prices |
| --- | --- | --- | ---: | ---: |
| Codex | 1 → 2, 1 → 1, 1 → 1 | 40.2%, −44.1%, −20.6% | 4.3% | −7.0% |
| Claude Code | 1 → 2, 2 → 1, 2 → 2 | 38.1%, −120.3%, −12.2% | −15.5% | −14.9% |

### What the agents actually did

| Client | Saved edits / 12 repairs | Tool actions across 48 tasks | Tokens including cache hits | Estimated spend |
| --- | ---: | ---: | ---: | ---: |
| Codex | 6 → 10 | 18 → 30 | 357,391 → 432,029 | $0.137085 → $0.156161 |
| Claude Code | 11 → 12 | 36 → 39 | 186,112 → 204,617 | $0.127422 → $0.140345 |

The 192 sessions used 315 model calls and 123 tool actions. No session hit the call limit or ended with a client error. The agents made 40 listings, two searches, 42 reads and 39 writes. Neither invoked the available check tool. The independent grader ran tests on saved functions and credited 17 repairs. More writes did not reliably produce more correct changes.

**All 144 non-code sessions skipped project content.** Neither setup used a project tool on those tasks. The exact answers and the 45 distinct writing responses also failed their accuracy checks independently of the lookup requirement. Zero successes cannot support a savings estimate. This is a result for one local model and the specified tools. It does not predict another model’s behavior or a paid service’s bill.

Together the calls consumed 357,610 fresh input, 791,475 cached input, zero cache writes and 31,064 output tokens. At the illustrative rates, the total was $0.561014 across both clients and both setups. The [public record](evidence.json) contains counters, outcome flags and anonymous votes. It cannot be used to reconstruct private replies.

## What changed

Each project starts at the same synthetic commit in both arms. It contains three short files and one existing instruction to preserve project conventions and unrelated files. The standard arm keeps that state. The APE arm runs `setup --agent codex --yes` or `setup --agent claude --yes`. The installer adds the [coding rule](../../../profiles/coding.md) to the existing client guide and records a receipt. The relay checks that the model gets the original request, the project convention and the expected number of copies of the rule. Setup requires no paid inference.

The [frozen plan](https://github.com/DattaDhebe/ape/blob/3dd0a3b427b034c2178d0eab7ede5677244d26a4/eval/agent/workspace/plan.json) assigns the same 16 projects to each arm and client in three repeats. Order rotates. Every comparison starts with an empty local server cache and uses one warm slot over the same ordered block of 16 projects. A new temporary project, CLI home and native session isolate each request. The cache can differ after a request because the model can choose different actions.

Both clients have five study tools available to the local model through a [restricted MCP server](tools.mjs). They can list files, search for a literal, read a file or line range, replace one existing JavaScript file and run public tests. Only code projects allow edits and tests. No shell, web access or external tools are offered to inference. The server sees only the public checks. The [transport](transport.mjs) presents Codex tool names in the flat format the local provider accepts and restores the namespace for dispatch. It keeps initial developer instructions separate from project and tool text. Both arms of each client use the same transport, tools, reasoning settings and model.

## What counts as success

Each user request gets one attempt, including up to eight provider calls and all intermediate tool actions. First and eventual success are equal here. An exit or limit counts as a failure even if an intermediate edit helped.

- [Code repairs](code.json) must save a JavaScript function to disk that passes two public and eight hidden checks per task. A code block in a reply earns no credit.
- [Extraction and classification](exact.json) require a successful file read or matching search, then an exact typed JSON object or a case-sensitive label.
- [Writing](writing.json) requires the same evidence of file access. Three independent blinded AI reviewers score four requirements. Each requirement needs a majority. Identical answers to one request share votes.
- A completed session, a low token count or an answer guessed without consulting the project cannot by itself earn a pass.

The [meter](meter.mjs) records each local provider call once and checks cumulative usage against the native client on completed sessions. For the pinned Ollama Messages stream, the first input count may be provisional. The final counters distinguish fresh and cached input. Any unknown or conflicting charge stops collection. Public tool telemetry contains the operation name, success flag and UTF-8 result length. Empty searches count as unsuccessful. The subsequent model input already includes tool output, so bytes never incur a second token charge.

Prices in USD per million tokens are $1 for fresh input, $0.10 for cached reads, $1.25 for cache writes and $4 for output. The second view prices all input at $1. Both include the guidance, model calls and failures. These are estimates. No hosted invoice, paid tools, hardware cost or evaluation labor is included. At 200 uses there is zero separate provider setup cost. The estimates divide all measured spend by correct tasks. With no passes the denominator is zero, so cost per success and comparative savings are undefined.

## Reproduce

To verify the committed results offline, use Node.js 22 or 24 from the repository root.

```sh
node eval/agent/workspace/evidence.mjs verify
node --test test/workspace-evidence.test.mjs test/workspace-report.test.mjs test/workspace-transport.test.mjs
```

For a new local sample use a clean trusted checkout with Node.js 22 or 24, Git, Codex CLI 0.177.4, Claude Code 2.1.351 and Ollama 0.40.22. Set `OLLAMA_MODELS` to a local store containing the exact `qwen3:4b-instruct` digest in [plan.json](plan.json). Use `APE_CLAUDE_BIN` for an alternate installed client path. Check the [five tools](tools.mjs) and [code grader](../code-grade.mjs) before running. These are for small trusted synthetic exercises. They do not provide isolation for hostile submissions.

```sh
node eval/agent/workspace/run.mjs audit
node eval/agent/workspace/run.mjs mock
node eval/agent/workspace/run.mjs collect
node eval/agent/workspace/evidence.mjs blind
```

The mock verifies a native file listing and its return to the model without making a live inference. Collection runs real local inference. It resumes only between complete blocks and refuses to replace an interrupted block. Keep `.agent-local/trials/` private. Have three independent reviewers score one `workspace-review-N.local.json` form each, changing only `checks` to four binary digits in rubric order. Each digit records whether its requirement passed.

`node eval/agent/workspace/evidence.mjs record` validates and writes the public numeric evidence exclusively. Run this step in a separate evaluation copy with the historical evidence moved aside. Do not replace an earlier result or publish private ledgers, review forms, tool arguments or answers.
