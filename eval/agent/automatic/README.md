# Automatic delivery of raw JSON

When a program expects one JSON object, surrounding Markdown can turn an otherwise correct reply into a failed task. The [local launcher](../../../ask.mjs) checks the user's request and the actual reply. It can remove a single Markdown fence around a valid object without changing a character inside. No additional model call is needed.

[Try the detector in your browser](https://dattadhebe.github.io/agent-prompt-engineer/agents/#raw) · [Read the frozen plan](plan.json) · [Inspect numeric results](results.json)

## Run it locally

Use Node.js 22 or 24, Git, local Ollama with `qwen2.5-coder:7b` already installed and the native client you want to run. Start in the root of a trusted Git project. If Claude Code is outside PATH, set `APE_CLAUDE_BIN` to the executable. Install the project instructions once, then start a read-only session. The first use of npx downloads the package from GitHub. The model runs locally.

```sh
npx --ignore-scripts github:DattaDhebe/agent-prompt-engineer#v0.5.0 --target .
npx --ignore-scripts github:DattaDhebe/agent-prompt-engineer#v0.5.0 ask codex
```

For Claude Code, change `ask codex` to `ask claude`. With a full checkout next to your project you can also run `node ../agent-prompt-engineer/ask.mjs codex` or `node ../agent-prompt-engineer/ask.mjs claude`. Paste the source material in the request. This launcher cannot inspect other source files or edit them.

> A shop sold 8 pears. Return only a JSON object with keys item and count. Use the plural item name and a numeric count.

The expected result is `{"item":"pears","count":8}`. Ask for a Markdown code block instead and the launcher leaves the model reply untouched. You can ask unrelated questions in the same session. Each line starts a fresh, independent read-only turn. Pipe one complete request for multiline input. Only the reply goes to standard output. Decisions and token counts go to standard error. Type `/exit` to finish.

**To turn it off**, add `--full` after the client name to keep all project references and pass replies through, or return to your ordinary CLI. The launcher does not edit your project or change CLI settings. The standard instruction installer adds project rules only. It cannot install a response filter in an arbitrary hosted client.

### When the rule runs

- The [detector](../../../profiles/raw-json.mjs) looks for an explicit English request for one raw object. It discounts quoted passages and marked data, and checks for conflicting requirements. Requests over 8,192 characters or replies over 65,536 characters pass through unchanged.
- The [filter](../../../profiles/json-object.mjs) accepts one plain or JSON-labelled fence around an object. It leaves arrays, malformed JSON, extra prose and multiple blocks unchanged. It does not check values, field names or duplicate keys. Validate the result before relying on it.
- The launcher checks the exact standard project instructions, pinned code and evidence, both pricing decisions, CLI version, model digest, provider, resident context size, tools, developer blocks and metered call. It keeps the original delivery when checks fail or another context change was applied. Projects with custom rules keep their original replies. The launcher also supports the existing [calibration for optional references](../context/README.md).
- The tested versions were Codex CLI 0.177.4, Claude Code 2.1.351 and Ollama 0.40.22. The launcher uses an isolated loopback server, a 12,288-token context, separate CLI homes and no shell or network tools for the model. It does not send requests to a hosted model. Normal local sessions skip the benchmark warmup, so the first call may cost more than the average.

The browser preview runs the same detector and filter on text in the tab. It cannot verify a local project, model or client.

## Results

All 96 measured attempts count, including the two distinct requests the rule skipped. Both clients improved in every repeat and kept every original pass. The model produced the same answers at the same cost for the two consumers. Only the delivered formatting differed.

| Client | Exact first passes, original → automatic | First-attempt accuracy | Estimated cost per correct object | Reduction |
| --- | ---: | ---: | ---: | ---: |
| Codex | 20 → 37 of 48 | 41.7% → 77.1% | $0.005171 → $0.002795 | 45.9% |
| Claude Code | 4 → 34 of 48 | 8.3% → 70.8% | $0.009182 → $0.001080 | 88.2% |

| Repeat | Codex passes of 16 | Reduction | Claude Code passes of 16 | Reduction |
| --- | ---: | ---: | ---: | ---: |
| 1 | 7 → 13 | 46.2% | 2 → 11 | 81.8% |
| 2 | 8 → 12 | 33.3% | 1 → 11 | 90.9% |
| 3 | 5 → 12 | 58.3% | 1 → 12 | 91.7% |

The rule selected 42 of 48 attempts per client. It removed 19 fences for Codex and 38 for Claude Code. Two of the 19 and eight of the 38 still failed the exact check. The small number of original Claude Code passes makes its percentage especially sensitive to the choice of tasks. Sixteen distinct requests cannot establish accuracy on other formats, languages or models. **No total tokens, model calls or money were saved in this comparison.** More first attempts met the requested output contract.

| Trial usage per consumer | Fresh input | Cache reads | Output | Setup for 200 uses | Projected total for 200 uses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex | 77,913 | 175,927 | 1,662 | $0.005248 | $0.430888 |
| Claude Code | 25,698 | 52,335 | 1,354 | $0.001586 | $0.153034 |

Trial token counts exclude setup. Each alternative pays for all calls, including failures and discarded formatting, plus one measured warmup per 200 projected requests. There were no cache writes, retries, fallback calls or tool charges. Eventual success equals first-attempt success. Illustrative rates per million tokens were $1 for fresh input, $0.10 for cached input, $1.25 for cache writes and $4 for output. The local model issued no bill. These estimates exclude hardware, electricity and engineering time. Repricing all input as fresh gives $0.013087 → $0.007074 per correct Codex delivery and $0.020957 → $0.002466 for Claude Code. The relative changes are identical because both alternatives share usage.

## Method and limitations

We used earlier language panels and the previous ten-task study during development. The [offline screen](../README.md#screen-a-candidate-offline) on those previous records showed that the final detector could reach eight of 18 Codex failures. Replaying the recorded formatting outcomes improved Codex from 12 to 20 passes out of 30, but the first repeat fell short of 30% savings. Claude Code improved from 1 to 12 with two undefined repeats. Those exploratory checks used no new model calls and are separate from the results above.

We [froze the detector, test data and scorer](https://github.com/DattaDhebe/agent-prompt-engineer/commit/3f1835a04cf08721b91ce7afe8aecb81bf8de5da) before scoring. An independent review checked all 38 expected fields across the [16 requests](tasks.json) and the [96 separate recognition checks](../../../test/fixtures/automatic-intent.json). The rule recognized 23 of 36 eligible requests and left all 60 other prompts alone. It missed 13 eligible requests. The rule is heuristic and can still make mistakes.

Both native clients started in clean Git projects with the same installed guide and import. A separate single-lane server started cold for each client, then stayed warm for three rotations, shifting the start by one each time. We verified the [local developer instruction adapter](../delivery/README.md#how-we-checked-the-instructions), model digest, tools and full original request on every turn. A single inference supplied both the untouched answer and the automatically delivered version. The grader required an exact object match including every key, type and value. The detector received no expected values. The earlier collector's formatting suggestion was ignored.

The plan required 30% lower estimated cost per correct delivery with no first-pass decline overall and in every repeat, at both prices for each client. At least one reply had to change, and a false selection in the separate language checks would block deployment. The benchmark tests first-turn local extraction only. It gives no evidence of savings for code repair, classification, writing or other clients.

## Verify or rerun

From this repository's root, these commands check the pinned inputs, recognition counts, recorded outcomes, usage, calculations and launcher safeguards offline.

```sh
node eval/agent/automatic/run.mjs audit
node eval/agent/automatic/run.mjs verify
node --test test/automatic.test.mjs test/ask.test.mjs test/agent-results.test.mjs
```

The public records contain numeric usage and pass flags. Regrading answers requires a fresh local run with the pinned versions. The first two commands below collect and score 96 attempts and two warmups in a new checkout. The runner refuses to overwrite existing trials. Keep raw outputs in the ignored `.agent-local/trials/` directory.

```sh
node eval/agent/automatic/run.mjs collect
node eval/agent/automatic/run.mjs score
node scripts/check-automatic.mjs
```

The last command runs a separate launch check excluded from the evaluation. It installs the standard rules in two temporary Git projects and starts the real CLI entry point. In the original six-call run, both clients removed one unwanted fence and delivered the exact object for the pear example. Both kept replies untouched for a Markdown request and for `--full`. The project instructions still passed the installation check afterward. The current eight-call check also verifies that each client still forwards a [record lookup](../records/README.md) to the model. Samples can vary.

We also ran the pear example with the packaged [v0.5.0 launcher](https://github.com/DattaDhebe/agent-prompt-engineer/tree/v0.5.0) in a fresh project. Both clients activated the formatter in automatic mode and bypassed it with `--full`. Codex delivered the exact object in both modes. Claude Code missed the exact answer in both. These four calls checked the installed launcher separately from the benchmark. Always check the values when consuming JSON.
