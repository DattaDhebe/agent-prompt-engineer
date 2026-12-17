# Can a coding agent reuse a verified project command?

[Try the interactive preview](https://dattadhebe.github.io/agent-prompt-engineer/agents/#work) · [Frozen comparison](comparison.json) · [All attempts and warmups](results.json) · [Separate retry experiment](#can-a-detector-recognize-a-stalled-retry)

**Keep both experiments off.** The learner verified four local command exits and correctly invalidated stale facts, but it recognized only 10 of 36 eligible questions. The stricter retry detector missed 12 of 20 stalls. Neither experiment establishes a cost saving.

## Results on 144 first attempts

The original setups returned zero exact command-only answers. The experimental setup passed 4/36 in Codex and 1/36 in Claude Code. All five exact answers came from questions where a command hint was supplied. We observed zero exact answers on the other 27 attempts per setup and client. The first-pass improvement was small, and there was no retrial of a failed answer.

**Percentage savings are undefined at both prices** because the original cost per successful task is undefined. This holds for every row, including the experimental Claude Code build result with no successes. Each pair below reads original → with memory. The final column uses discounted reads.

| Client and question | First passes by round | Passes out of 18 | On questions selected for hints | Estimated cost per success |
| --- | --- | ---: | ---: | ---: |
| Codex · test | 0→1, 0→1, 0→1 | 0→3 | 0→3 of 6 | undefined → $0.012252 |
| Codex · build | 0→1, 0→0, 0→0 | 0→1 | 0→1 of 3 | undefined → $0.036645 |
| Claude Code · test | 0→0, 0→0, 0→1 | 0→1 | 0→1 of 6 | undefined → $0.029848 |
| Claude Code · build | 0→0, 0→0, 0→0 | 0→0 | 0→0 of 3 | undefined → undefined |

Each setup handled 36 requests per client and three warmups. The following table prices every task, including every failure. The warmups appear separately. Spending remained within 1% of the original in both clients.

| Setup | Fresh input | Cache reads | Output | Trial tokens | Trial spend | Warmup spend |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex original | 57,449 | 131,944 | 373 | 189,766 | $0.072135 | $0.015800 |
| Codex with memory | 57,624 | 131,940 | 409 | 189,973 | $0.072454 | $0.015796 |
| Claude Code original | 57,307 | 764 | 662 | 58,733 | $0.060031 | $0.004855 |
| Claude Code with memory | 57,481 | 764 | 537 | 58,782 | $0.059705 | $0.004855 |

### How many answers missed only the format?

A [post-study diagnostic](diagnose.mjs) checked the local replies. In 46 cases the correct command appeared alone inside inline backticks or a single Markdown code block. The scoring contract requires plain text, so they remain failures. A mere mention can include incorrect alternatives or extra actions. No proposed command from a reply was executed.

| Setup and topic | Exact | Wrapped only | Other mention | Absent |
| --- | ---: | ---: | ---: | ---: |
| Codex original · test | 0 | 0 | 0 | 18 |
| Codex original · build | 0 | 5 | 3 | 10 |
| Codex with memory · test | 3 | 3 | 0 | 12 |
| Codex with memory · build | 1 | 6 | 4 | 7 |
| Claude Code with memory · test | 1 | 15 | 2 | 0 |
| Claude Code with memory · build | 0 | 5 | 12 | 1 |
| Claude Code original · test | 0 | 12 | 6 | 0 |
| Claude Code original · build | 0 | 0 | 16 | 2 |

Run `node eval/agent/work/diagnose.mjs` with the original local ledger to reproduce these counts. Formatting accounts for only part of the problem. For example, none of the 18 original Codex answers to test questions even contained a recognized npm test command.

## How does the learner work?

[Command memory](../../../profiles/work.mjs) retains fixed command names and opaque identifiers in memory. The [snapshot](project.mjs) covers the canonical checkout path, exact package and lock bytes, and a caller-supplied environment fingerprint. It checks for a pinned npm, pnpm or Yarn version, matching lock format and a declared script. It declines ambiguous layouts, workspaces, links and competing configurations. It recognizes common lockfile structures without a full YAML parser.

A verified zero exit in each of two sessions is required for a particular command. Replaying the same session cannot establish that fact. An unverified outcome clears memory. Changing a fingerprint invalidates the previous observation even if the earlier fingerprint returns. A hint states what worked earlier. The observer must update the environment fingerprint when the toolchain or dependencies change. There is no proof the next execution will succeed.

The [local fixture](project.mjs) created a fresh temporary npm project and ran only fixed Node version checks through its synthetic test and build scripts. The two observation sessions are pairs of independent npm subprocesses with distinct session identifiers. Four successful exits confirmed two commands. Both same-session replays, the cross-topic check, an aborted observation and three changes to the script, lock and environment all behaved as expected. Only npm had real subprocess trials. The checks for other managers use synthetic fixtures.

The [first screen](https://github.com/DattaDhebe/agent-prompt-engineer/commit/b35207e62362415da4ca433532cec6f641c76b8f) froze the policies before scoring. The [96 questions](../../../test/fixtures/project-command-intent.json) included 18 ordinary test questions, 18 build questions and 60 controls. The selector reached five test and five build questions, missed 26 eligible questions and stayed quiet on every control. It needed at least nine correct selections in **each** group and zero wrong selections. It missed that threshold before collecting model answers.

## How did we measure the effect?

We [froze the comparison](https://github.com/DattaDhebe/agent-prompt-engineer/commit/761ea3600e2ccecd4d70afd6ab416aef7142a187) before inference. The independently authored [12 new questions](questions.json) share no exact request with the screen. The assistant was asked for a single command. The learner recognized two test questions and one build question before collection. We included all nine abstentions in each repeat.

- Codex CLI 0.177.4 and Claude Code 2.1.351 used the same local `qwen2.5-coder:7b`, Ollama 0.40.22, stock roles, tool restrictions and default reasoning in both setups. We used a disposable Git project and a fresh CLI home per turn. Both setups saw the standard guide plus an identical command-only output requirement.
- On a match the runner added one fixed fact to the temporary guide before the experimental turn. It rechecked the fingerprint each time. No user request was rewritten. Both native clients passed six additional no-inference checks each. The collector verified the actual request, full guide, runtime, stock role and tools before sending each trial.
- Each client and setup ran all 12 questions three times in rotated order. We alternated which setup ran first. Each block started with a cold, single-lane server, a 12,288-token context and one warmup. There were 144 attempts, 12 warmups, no paid calls, no retries and no cache writes. First-pass and eventual success coincide.
- For tests, the accepted answers after trimming surrounding whitespace were `npm test`, `npm t` and `npm run test`. For builds only `npm run build` passed. Code fences, commentary and extra commands fail. The learner has no access to the grader.
- Estimated rates per million tokens are $1 fresh input, $0.10 reads, $1.25 writes and $4 output. The sensitivity check prices every input at $1. We scale spending on all attempts to 200 future requests, add one warmup and divide by projected successes. A repeat uses its own warmup and the pooled estimate uses the mean. The four npm checks had no inference or paid tool charges. Estimates exclude machine time and energy. Ollama issued no invoice.
- Each topic and client must save at least 30% per correct answer with no first-pass decline overall and in each round under both prices. Zero successes give undefined cost per success. The independent language screen can veto a numerical pass.

The unassisted model could only infer a likely command. This isolates what happens when a read-only agent can reuse one confirmed fact. Tool-enabled agents can inspect a package directly. We measured neither the cost of that search nor real-world use across different package managers. These command questions supplement the [four main workloads](../README.md).

## Can a detector recognize a stalled retry?

We tested this separately, without the learner. All rules receive the same exact command and diagnostic identities, outcome, project revision and request boundary. A change to either string changes the identity. No command from a trace runs. The detector outputs a fixed advisory at most once per request and cannot stop an agent.

The [original 40 traces](../../../test/fixtures/tool-stalls.json) incremented the turn identifier on every command. The observer treats a turn as a user request, so each command cleared the history. Every rule detected 0/16 labeled stalls and gave 0/24 false alarms. That fixture checks isolation across requests. It could not test a stall inside one request.

We [froze another panel](https://github.com/DattaDhebe/agent-prompt-engineer/commit/aadd6b3a50a2b9b88459ea81a6f3df02c7c109fe) without changing the rules. Its [48 independent traces](../../../test/fixtures/within-request.json) contain 20 stalls, 22 productive or uncertain single requests and six controls across user requests. The first warning at any position in a stall counts as a detection. A warning anywhere else is a false alarm.

| Rule | Detected | Missed | False alarms |
| --- | ---: | ---: | ---: |
| Three identical failures | 12/20 | 8 | 4/28 |
| Also detect two alternating failures repeated twice | 16/20 | 4 | 4/28 |
| Require a recognized diagnostic and check cycles of one to three commands | 8/20 | 12 | 0/28 |

The diagnostic rule recognized six single-command stalls, one two-command cycle and one three-command cycle. It ignored transient errors and uncertain results. No rule combined at least 10 detections with zero false alarms.

### What happened in the native clients?

These were separate scripted, local protocol checks. The tools and clients were real. A mock provider chose the fixed steps. No charge or saving is attributed to them.

- [Claude Code](claude-probe.mjs) ran one successful Node version check and three identical bad-option commands. The four calls shared a prompt identifier. The [failure hook](https://code.claude.com/docs/en/hooks#posttoolusefailure) delivered the advisory to the next request only after the third failure. The test cannot show whether a model would heed the suggestion.
- [Codex](codex-probe.mjs) used its [JSON event stream](https://developers.openai.com/codex/noninteractive). The isolated Windows read-only session rejected all four file lookups before execution. All four events had unknown exit status and empty output. There were zero advisories. This is a negative test only. Positive detection and delivery in Codex remain unverified. We did not change [hook trust](https://developers.openai.com/codex/hooks#review-and-trust-hooks) or the user's configuration.

## Reproduce

From the repository root, use Node 22 or 24. These checks run offline with no model and no project scripts.

```sh
node eval/agent/work/audit.mjs
node eval/agent/work/within.mjs --details
node eval/agent/work/run.mjs audit
node eval/agent/work/report.mjs verify
node --test test/work.test.mjs test/work-project.test.mjs test/work-results.test.mjs
```

To exercise the disposable command fixture, run `node eval/agent/work/project.mjs` with npm bundled alongside Node. To run the native protocol probes, set `APE_CLAUDE_BIN` to the native executable and run `node eval/agent/work/claude-probe.mjs` and `node eval/agent/work/codex-probe.mjs`. These checks use temporary homes and loopback endpoints.

For fresh measurements use a clean trusted checkout with the [pinned runtime](../prefix/README.md#collect-new-observations). Use a checkout without the published `eval/agent/work/results.json` when scoring a new run. Both output files are exclusive. A stop invalidates a full comparison. Preserve the interrupted file and never replace a failed attempt.

```sh
node eval/agent/work/run.mjs mock
node eval/agent/work/run.mjs collect
node eval/agent/work/report.mjs score
```

Only synthetic questions, command names, counts, version and configuration identifiers, grades and usage belong in the public record. Keep the raw trial ledger and client logs local.
