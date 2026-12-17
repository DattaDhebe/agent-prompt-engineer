# Can a lookup replace an individual model call?

**Keep automatic lookups disabled.** The rule answered four of 18 distinct questions locally, all correctly. Every other question went to the same model with the original instructions. Claude Code missed the cost threshold and lost accuracy in one repeat. An interrupted Codex run left an unknown charge, so its total saving is inconclusive.

[Try a lookup and a conversion in your browser](https://dattadhebe.github.io/agent-prompt-engineer/agents/#records) · [Frozen plan](plan.json) · [Completed blocks](results.json) · [Interrupted attempt](interruption.json)

## What changed

There were 54 task evaluations in each completed block. The original used 54 model calls and the candidate used 42 model calls plus 12 local answers. This gives **216 task evaluations** across both clients and setups, with 192 model calls and four warmups. No graded answer was retried in a completed block. First and final passes agree there.

| Client | First passes per repeat, out of 18 | Total first passes | Estimated cost per success | Completed-block change |
| --- | --- | --- | --- | --- |
| Codex | 6→8, 4→10, 3→7 | 13→25 | $0.010492 → $0.004092 | 61.0% lower* |
| Claude Code | 12→10, 11→13, 9→11 | 32→34 | $0.001258 → $0.000937 | 25.6% lower |

\* These figures describe the completed blocks alone. We cannot determine total cost per success for Codex including the interrupted attempt.

**Claude Code.** The rule recovered four errors. On unchanged model requests, there were two gains and four losses. Those changes cannot be attributed to better wording. Estimated cost per correct answer fell 4.3%, 36.2% and 36.9% by repeat. The first repeat lost two correct answers. Repricing all input as fresh yielded 25.8% savings overall. Both comparisons failed the deployment checks.

**Codex.** In the two complete blocks, the lookup recovered ten original errors. On the remaining requests the agent gained four passes and lost two. At observed prices, the completed-block differences were 44.8%, 70.5% and 66.8% lower cost per success. Pricing all input as fresh gave a 60.2% reduction across those blocks. The interruption below prevents a complete cost comparison.

### Trial usage

Totals include cache reads. Trial spending excludes warmup. The cost per success above includes one warmup at 200 projected tasks per setup. The [dashboard](https://dattadhebe.github.io/agent-prompt-engineer/agents/#records) lets you reprice all input at the fresh rate.

| Client and setup | Fresh input | Cached input | Output | Trial tokens | Trial cost | Warmup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex original | 96,053 | 197,911 | 4,784 | 298,748 | $0.134980 | $0.005237 |
| Codex lookup | 75,539 | 153,932 | 2,487 | 231,958 | $0.100880 | $0.005245 |
| Claude Code original | 31,868 | 64,792 | 373 | 97,033 | $0.039839 | $0.001585 |
| Claude Code lookup | 25,062 | 50,946 | 314 | 76,322 | $0.031413 | $0.001591 |

Rates per million tokens are illustrative. We used $1 for fresh input, $0.10 for cached input, $1.25 for cache writes and $4 for output. There were zero cache writes and paid tool charges. Local Ollama issued no bill. These estimates exclude hardware, power and software development costs.

### Interrupted work

Codex stopped during the first optimized block. We preserved all recorded usage, including a warmup and ten task calls with two passes. This consumed 23,205 fresh input, 36,651 cached input and 379 output tokens. The cost outside the completed blocks was **at least $0.028386** at observed prices or $0.061372 at fresh prices. The next call failed without a usage record. Treating this failure as free would understate cost. We did not mix these partial results into the repeats or use the new run to erase the failure.

Claude Code's baseline server twice failed its readiness check before issuing any model calls. A separate startup check took 31 seconds against a 30-second limit. We extended the readiness window to 120 seconds for that block and a clean rerun of the stopped Codex block. The [recovery test](../../../test/record-recovery.test.mjs) compares the launcher and trial loop with the original sources. The longer wait applies only to server readiness. Model settings, per-call timeouts, inputs, retry policy and grading stayed fixed.

## What the rule can answer

The [measured rule](../../../profiles/records.mjs) checks a user's question against the keys and literal values of the pasted records. It needs a unique string identifier, a single result field and a request for a plain value. It rejects duplicate identifiers, mixed structures, lost numeric precision, unknown qualifiers and ambiguous selectors. It never reads an answer key or previous conversation.

On [100 independent language checks](../../../test/fixtures/records-intent.json), the rule recognized three of 40 eligible questions and left all 60 other requests untouched. Many people asked a direct question without explicitly describing the answer format. The rule deferred most of those questions.

A later review found a different problem. Asking for a date as a weekday could produce the stored date. An [extra check](../../../profiles/literal.mjs) now catches requests involving conversions and field metadata in the browser preview. We [froze it](https://github.com/DattaDhebe/agent-prompt-engineer/commit/892075fadee50b72423bcd3bdec228bc44d31278) before testing [50 new cases](../../../test/fixtures/lookup-transformations.json) that all require deferral. The original rule incorrectly selected one. The extra check rejected all 50. It left all 118 earlier decisions and returned values unchanged. It has no independent live cost comparison.

A [broader language experiment](../pasted/README.md) recognized more formatting variations and still deferred 16 of 20 new tasks. Only the measured comparison above has live model usage.

## Reproduce

We [froze the study](https://github.com/DattaDhebe/agent-prompt-engineer/commit/bc1cdcc256962e589f5ccad7bc38d527977037bb) before measurement. Earlier table and lookup cases were development material. The [18 new tasks](tasks.json) used three rotations with a different starting question each time. Each block started with a cold local server and one warmup, then retained the loaded model. Cache usage can diverge after local completions. Each inference used a fresh read-only client home, the same installed instructions and the same verified local model, developer adapter and tool definitions. See the [base plan](../plan.json) for versions. We attempted Codex original then lookup and Claude Code lookup then original, followed by the recovery runs described above.

The rule saw only the current request. We compared each result with the exact string in the answer key, trimming outer whitespace on model replies. All failures and deferrals count. The offline review rebuilds local decisions from the frozen data and checks every model call's position and usage. The final evidence check adds the interruption and safety results to the original block scores.

```sh
node eval/agent/records/run.mjs audit
node eval/agent/records/evidence.mjs
node --test test/records.test.mjs test/record-guard.test.mjs test/record-policy.test.mjs test/record-recovery.test.mjs
```

For new measurements use a clean checkout, Node.js 22 or 24, Git, the pinned native clients and the installed local model. If needed, set `APE_CLAUDE_BIN` to the native Claude Code executable. Collection refuses to overwrite prior records.

```sh
node eval/agent/records/run.mjs collect
node eval/agent/records/run.mjs score
```

The scorer writes the complete block results to `.agent-local/trials/record-results.local.json`. Its figures describe those blocks alone. Review all interruptions separately before making a decision. Keep raw answers, private questions and logs local. Run `node scripts/check-automatic.mjs` separately to check that live clients continue to send lookup questions to the model while retaining the verified JSON delivery rule.
