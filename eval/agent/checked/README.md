# Do checks on save help an agent fix its own mistakes?

[Compare both clients and all three setups](https://dattadhebe.github.io/ape/agents/#checked) · [Frozen plan](https://github.com/DattaDhebe/ape/blob/99a221c9e7d50bf3e0a989ecaa7a2ef94c68b1c2/eval/agent/checked/plan.json) · [Public measurements](evidence.json)

**Keep the standard setup.** The combined experiment raised correct repairs from 6 to 9 out of 12 in both clients. It also cost more per correct repair in one repeat for each client. None of 72 classification attempts across the three setups produced a correct result. Neither client met the goal.

## Results

Each setup faced the same 48 attempts per client. The workload tables show **Standard → Short → Short + checks** for first passes and estimated cost per pass. Savings compare Standard with Short + checks only. The main price discounts cache reads. “Full input” charges the fresh rate for all input. A negative saving means cost increased. A dash means zero successes left the comparison undefined. The [interactive report](https://dattadhebe.github.io/ape/agents/#checked) shows all three comparisons, each repeat, input sources and tool use.

### Codex

| Setup | Passes / 48 | Calls | Avg. first input | Total tokens | Cost per pass | Full input |
| --- | --- | --- | --- | --- | --- | --- |
| Standard | 12 | 94 | 5,283 | 519,936 | $0.014480 | $0.045721 |
| Short | 20 | 101 | 1,855 | 215,050 | $0.007199 | $0.012547 |
| Short + checks | 18 | 108 | 1,855 | 240,291 | $0.008655 | $0.015664 |

| Workload | Passes / 12 | Cost per pass | Savings | Full input | Savings by repeat |
| --- | --- | --- | --- | --- | --- |
| Code | 6 → 9 → 9 | $0.013870 → $0.007650 → $0.009066 | 34.6% | 62.2% | 51.3% / 44.3% / -11.4% |
| Extraction | 6 → 6 → 6 | $0.005649 → $0.005049 → $0.005039 | 10.8% | 40.2% | 6.4% / 18.8% / 5.7% |
| Classification | 0 → 0 → 0 | — → — → — | — | — | — / — / — |
| Writing | 0 → 5 → 3 | — → $0.004666 → $0.007487 | — | — | — / — / — |

### Claude Code

| Setup | Passes / 48 | Calls | Avg. first input | Total tokens | Cost per pass | Full input |
| --- | --- | --- | --- | --- | --- | --- |
| Standard | 10 | 94 | 2,033 | 214,958 | $0.014999 | $0.024698 |
| Short | 16 | 134 | 1,071 | 188,440 | $0.008199 | $0.014803 |
| Short + checks | 14 | 136 | 1,071 | 195,676 | $0.009705 | $0.017604 |

| Workload | Passes / 12 | Cost per pass | Savings | Full input | Savings by repeat |
| --- | --- | --- | --- | --- | --- |
| Code | 6 → 6 → 9 | $0.011129 → $0.011795 → $0.007933 | 28.7% | 38.7% | 79.6% / -59.0% / 29.1% |
| Extraction | 3 → 8 → 4 | $0.010241 → $0.002733 → $0.006073 | 40.7% | 28.4% | 6.9% / 65.2% / 23.5% |
| Classification | 0 → 0 → 0 | — → — → — | — | — | — / — / — |
| Writing | 1 → 2 → 1 | $0.026482 → $0.008572 → $0.016520 | 37.6% | 18.4% | — / — / — |

Across this particular mix, the combined setup lowered estimated cost per success by **40.2% in Codex** and **35.3% in Claude Code** with discounted reads. With full-price input the figures were 65.7% and 28.7%. These totals divide all attempt costs by all passes. They hide the classification failures, variation across repeats and a loss in Claude Code writing accuracy in the third repeat. The decision requires each workload to pass.

### What did automatic checks add?

- **Codex** passed 9/12 repairs with or without automatic checks under the short role. Adding checks took 57 calls instead of 48. Estimated repair cost per success increased 18.5% at discounted rates. In the last repeat the agent passed two repairs, down from four.
- **Claude Code** went from 6/12 to 9/12 repairs under the short role when checks were added. Both setups used 57 calls for repairs. Estimated repair cost per success fell 32.7% overall at discounted rates but rose 45.0% in repeat two.
- The two agents made 38 successful saves with automatic checks. Public tests passed 20 times and failed 18 times. All five sessions with a failed first save had another edit. Only two of the five ultimately passed full grading, one per client. Both clients passed full grading on nine of the ten sessions whose final save passed public tests.
- On other workloads the check never ran. The short role alone had the most correct tasks in each client. **Claude Code extraction** was the only workload in any pair to clear all thresholds at both prices. With just the role change it went from 3 to 8 passes, saving 73.3% with discounted reads and 64.7% at full input. The combined setup passed only four extractions. Cache history and generation can differ across blocks, so we cannot attribute this change to a check on those requests.

All 667 model calls had verified usage. The 379 tool actions included three agent-requested checks. Two Claude Code sessions with the combined setup hit the eight-call limit, one repair in repeat two and one classification in repeat three. Both failed and all their charges count. All other sessions finished. The three reviewers agreed on all four criteria for each of 45 distinct writing responses.

## What changed

The earlier [project experiments](../README.md#real-project-tools-and-saved-edits) exposed a check tool, but agents could finish with a broken edit without asking it to run. This study tests whether including a public test result in the existing save response helps.

| Setup | Native instructions | After a successful write |
| --- | --- | --- |
| Standard | Client default | Saved. |
| Short | [Short role](../../../profiles/desk.md) | Saved. |
| Short + checks | Same short role | Saved, followed by the public test status |

The main comparison is Standard → Short + checks. Compare Standard → Short for the role alone and Short → Short + checks to isolate automatic feedback under the short role. All three comparisons reuse the same 288 sessions. No check runs on a read, search or rejected write. A returned failure never changes the success of the save itself.

## How we measured

Each of 16 new synthetic projects ran once per repeat in each of three setups on Codex CLI 0.177.4 and Claude Code 2.1.351. Three repeats give 48 sessions per setup per client. Each of the 18 blocks started with a fresh Ollama 0.40.22 process and one initially empty cache slot. The task order matched within a repeat. We rotated both task order and setup order between repeats. Cache hits can diverge as calls change, including on requests without any writes.

Each session used a clean Git project, an isolated client home, unchanged project guidance and the original user request. The clients used the same pinned local `qwen3:4b-instruct` model, 16,384-token context, reasoning settings and five [project tools](tools.mjs). A [local adapter](transport.mjs) translates client requests for Ollama. The model could list, search and read project files, replace one approved function and run public tests. It had no shell or network tool.

One session is one attempt, with up to eight calls including internal repairs. Each call allows up to 2,048 generated tokens across all setups, following the [earlier usage investigation](../desk/README.md). There is no second user attempt, so first and eventual successes are equal. Exits and limits fail. A response with unverifiable usage fails the task, leaves the bill incomplete and breaks the cache history. The runner preserves earlier charges, starts a fresh server for the remaining tasks and never reruns the failed task. Missing usage rules out qualification for affected comparisons. An unavailable automatic check also rules out qualification.

- Each of four [code repairs](code.json) needs a saved executable change that passes two public and eight hidden cases. Only the public tests are available to the model. A passing public test alone earns no credit.
- In each other workload, two requests supply all needed facts. Two require project files and a nonempty successful read or matching search. Recorded tool types and byte counts cannot establish which file the agent read.
- [Extraction and classification](exact.json) require typed JSON equality and exact case-sensitive labels respectively. Three independent AI reviewers grade each distinct [writing response](writing.json) per task without setup labels. All four rubric criteria need a majority.

We price each model call once, including failed attempts and tool continuations. The model input meter includes tool results and instructions. The setups require no optimizer inference, separate tool fee or provider setup charge over 200 expected uses. Hardware and grading are excluded. These are estimates from measured usage on one local model. There is no hosted bill.

Illustrative rates per million tokens are $1 for fresh input, $0.10 for cache reads, $1.25 for cache writes and $4 for output. Full input reprices the same calls at $1 for every input token. Divide all attempt costs by correct tasks for cost per success. Savings equal one minus the new cost per success divided by the previous one. Zero successes or incomplete usage leave cost per success undefined.

Every workload must save at least 30% and hold or improve first-pass accuracy overall and in every repeat at both prices. Losing first passes on either the self-contained or file-dependent subset also disqualifies that workload. The stretch goal is 50%. Four distinct projects per workload and one model limit generalization. Replacing a native role changes behavior as well as token counts. The installer leaves roles and tool results unchanged.

## Reproduce the comparison

To audit published data offline, use Node.js 22 or 24 from the repository root.

```sh
node eval/agent/checked/run.mjs audit
node eval/agent/checked/evidence.mjs verify
node --test test/checked-*.test.mjs test/save-check.test.mjs
```

The verifier checks the frozen plan, schedule, votes and accounting. It can reconstruct the scores from the recorded grades. Independent regrading requires the private outputs. The dashboard also shows what happened after a failed first save. These session counts describe the recorded tool sequence and have no effect on scoring.

For new trials, use a separate trusted checkout with Git and the pinned client and Ollama versions above. Point `OLLAMA_MODELS` to a local store containing the [exact model digest](plan.json). Set `APE_CLAUDE_BIN` if Claude Code needs a separate path. Review the [client](client.mjs), [server](tools.mjs) and [grader](../code-grade.mjs) first. The harness is for trusted synthetic projects only.

```sh
node eval/agent/checked/run.mjs mock
node eval/agent/checked/run.mjs collect
node eval/agent/checked/evidence.mjs blind
```

The mock checks native activation and tool feedback without inference. Collection resumes only between complete blocks. Give each of three independent reviewers one `checked-review-N.local.json` file in `.agent-local/trials/`. Reviewers change only `checks` to four digits in rubric order, 1 for pass and 0 for fail. Run `node eval/agent/checked/evidence.mjs replicate` to store a new private `checked-replication.local.json` in that directory. Keep the entire directory private.

## Try the callback in a trusted host

The [source module](../../../profiles/save-check.mjs) works with a compatible Node.js tool server for any client. It is experimental and separate from `ape setup`. An MCP connection by itself does not activate it. See [the study server](tools.mjs) for a working integration.

```js
import { createSaveCheck } from './profiles/save-check.mjs';

const afterWrite = createSaveCheck({
  target: 'src/save.js',
  async check() {
    const passed = await runApprovedCheckInIsolation();
    if (typeof passed !== 'boolean') throw new Error('Test unavailable');
    const text = passed ? 'PASS public tests.' : 'FAIL public tests.';
    return { isError: !passed, content: [{ type: 'text', text }] };
  },
});

// In the host, after the authorized write, while holding the write lock.
const { result, checked } = await afterWrite({
  name: 'write_file', path: savedPath, result: originalResult,
});
```

The host supplies the approved check, canonical relative path and original tool response. It must enforce file containment, write permissions, isolation and a timeout, and serialize writes through the check. Never run a command provided by the model or forward raw logs, secrets or hidden tests. Construct a single public line of at most 512 UTF-8 bytes. The filter is a precaution and cannot detect every private value.

Send only `result` to the client. The callback acts only on a single successful text block containing exactly `Saved.` for the approved file. An ineligible operation returns the original response with `checked: null`. An exception or rejected summary returns the original response with `checked: 'unavailable'`. To disable feedback, return the original tool response directly.
