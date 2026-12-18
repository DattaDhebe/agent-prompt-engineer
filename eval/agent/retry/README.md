# When another attempt helps

**Keep the standard role.** A shorter retry helped Codex on some function repairs, but correct first answers fell in other tasks and the original run was interrupted. No automatic role switch or stopping rule is enabled. [Explore all rounds](https://dattadhebe.github.io/ape/agents/#retry).

This is a local, read-only experiment with repeated requests. It does not measure APE’s project instructions, file editing or a hosted bill. The [coding exercise](../../../examples/save-button) is a separate way to try those instructions in your own client.

## What happened on a third attempt?

Across the completed pairs, 48 sequences had two identical rejected answers. **Three recovered on the next attempt.** Stopping after a duplicate would have lost those three passes. Each row counts sequences within one client and setup. An identical pair requires an exact match of two nonblank replies to the same request.

| Client | Retry role | Identical pairs | Recovered | Third calls cost | Other failed pairs | Recovered | Third calls cost |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex | Standard | 15 | 1 | $0.032102 | 35 | 1 | $0.092321 |
| Codex | Short | 12 | 1 | $0.021611 | 27 | 2 | $0.056288 |
| Claude Code | Standard | 13 | 1 | $0.002810 | 19 | 0 | $0.011664 |
| Claude Code | Short | 8 | 0 | $0.000696 | 20 | 2 | $0.009091 |

The optional interactive `ask --track` launcher uses a [per-task comparison](../../../profiles/rejection.mjs). When you mark a reply wrong with `/retry` and the next reply matches, it warns on standard error once. You decide whether to finish with `/fail` or retry. It keeps one fingerprint in memory, never saves it and never shares it across tasks. `--full` disables the notice. No cost reduction is attributed to the notice.

## Results by workload

Each cell compares standard → short retry. Each side has 18 sequences, from six tasks repeated three times. First attempts always use the standard role and can vary independently. The short role applies only to the second and third calls. The final column prices all input at the fresh rate. Negative savings mean higher estimated cost per eventual pass.

| Client | Workload | First passes | Passes by third | Calls | Cost per pass with cache | Savings with cache | Full input |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex | Code | 3 → 3 | 3 → 11 | 48 → 41 | $0.047469 → $0.009822 | 79.3% | 84.7% |
| Codex | Extraction | 11 → 11 | 13 → 16 | 31 → 27 | $0.005582 → $0.003682 | 34.0% | 44.9% |
| Codex | Classification | 3 → 3 | 3 → 4 | 48 → 48 | $0.034851 → $0.024250 | 30.4% | 54.6% |
| Codex | Writing | 4 → 3 | 5 → 5 | 54 → 54 | $0.025595 → $0.023726 | 7.3% | 40.8% |
| Claude Code | Code | 10 → 12 | 11 → 12 | 33 → 30 | $0.004758 → $0.004444 | 6.6% | 29.2% |
| Claude Code | Extraction | 15 → 13 | 15 → 18 | 24 → 24 | $0.002228 → $0.002002 | 10.1% | 27.6% |
| Claude Code | Classification | 1 → 0 | 4 → 4 | 50 → 50 | $0.009724 → $0.011614 | −19.4% | 34.0% |
| Claude Code | Writing | 10 → 9 | 11 → 12 | 54 → 54 | $0.004448 → $0.004731 | −6.4% | 37.2% |

The first two intact rounds alone give different estimates. For example, Codex classification moves from 7.0% to 30.4% savings when the extra round is included. Claude Code classification had zero standard passes in the extra round, so its per-pass comparison there is undefined.

| Workload | First two rounds only, Codex | First two rounds only, Claude Code | Codex rounds 1 / 2 / extra | Claude Code rounds 1 / 2 / extra |
| --- | ---: | ---: | --- | --- |
| Code | 79.2% | −1.9% | 81.9% / 75.6% / 79.5% | −2.1% / −1.6% / 23.5% |
| Extraction | 24.3% | 10.9% | 24.3% / 25.3% / 50.0% | 7.4% / 14.5% / 8.6% |
| Classification | 7.0% | −142.1% | 8.5% / 5.5% / 53.8% | −143.8% / −140.4% / undefined |
| Writing | −23.8% | −1.7% | −85.2% / 6.9% / 53.8% | 13.7% / −17.5% / −15.5% |

These percentages use discounted cache reads and all writing calls. Reviewers graded writing after collection. Charging only through the first passing writing answer in a replay gives 4.4% savings for Codex and −2.0% for Claude Code with discounted reads, or 36.3% and 26.2% with full input prices. This replay keeps cache effects from calls that actually ran.

## What the experiment counted

- The [original plan](plan.json) froze 24 synthetic requests, both clients, both setups and three repeats. Codex CLI 0.177.4 and Claude Code 2.1.351 used local Qwen3 4B Instruct on Ollama 0.40.22. The system installation changed to 0.40.23. The supplemental collection used a separate copy of 0.40.22 to preserve the runtime check.
- Each trial used a fresh client home, the same request and no prior response or answer key. Function tests, typed JSON or exact labels decided when to stop. Writing always used three calls. Three blinded AI reviewers graded 170 distinct task and answer pairs including the incomplete block. A majority had to accept each of four criteria. Identical replies to the same task share votes. The public paired evidence uses 158 sets of votes.
- The [first two rounds](combined.mjs) cover 192 sequences, 446 task calls and eight warmups. The separately [planned supplement](supplement.json) covers 96 sequences, 224 task calls and four warmups. All 670 task calls had usage. They consumed 894,575 fresh input, 1,118,918 cached input and 46,205 output tokens. The 12 warmups used 41,397 fresh input and 24 output tokens.
- Estimated task spend was $1.191287, with another $0.041493 in actual warmups at illustrative prices. Per million tokens, fresh input costs $1, cached reads $0.10, cache writes $1.25 and output $4. There were no cache writes or separately charged tools. Per-pass figures include every attempt plus one measured warmup per 200 tasks, divided by eventual successes. Actual warmups are never added twice. These estimates exclude hardware and evaluation labor.
- **The original third round is incomplete.** It stopped after two failed attempts on task 20 of the Codex standard block. Of 19 completed sequences, four passed. There were 15 code, 8 extraction, 15 classification and 15 writing calls. Those 53 known calls cost an estimated $0.131679 plus one $0.005330 warmup. The next charge is unknown. This block is accounted for separately and the original total remains unknown. The combined comparison is descriptive only.

## Verify the report

From the repo root with Node.js 22 or 24, these commands verify the frozen schedules, public measurements and both accounting views without a model.

```sh
node eval/agent/retry/run.mjs audit
node eval/agent/retry/repeat.mjs audit
node eval/agent/retry/combined.mjs verify
node --test test/retry-combined.test.mjs test/retry-partial.test.mjs test/retry-results.test.mjs
```

[Public evidence](evidence.json) contains grades, token counts, exact-match flags and aggregate interruption data. The [verifier](combined.mjs) checks block origins and vote usage before scoring. Call `published()` for the three descriptive pairs or `originalPairs()` for only the two complete original pairs. Public records cannot independently reconstruct private replies.

For a fresh replication, follow the [local study prerequisites](../lean/README.md), then use `node eval/agent/retry/run.mjs mock` and `node eval/agent/retry/run.mjs collect` in a fresh checkout. This runs real local inference. Grade a complete new collection separately. The supplemental runner and combined report are specific to the historical interruption. Do not intentionally interrupt a new run.

For the advisory alone, `node scripts/check-repeat.mjs` and `node scripts/check-repeat.mjs --4b` exercise normal and bypass paths on local 7B and 4B models. Both clients produced exactly one notice in normal mode, none in bypass and four counted calls per session. The 32 scripted calls test behavior and accounting only.
