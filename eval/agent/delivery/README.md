# Delivering one JSON object with project instructions installed

A program expecting raw JSON can reject a correct object inside a Markdown code fence. The fixed pipeline removes a single plain or JSON fence only if its complete contents parse as an object. The text inside stays unchanged. The model, tools and input are identical for both consumers.

**Codex cleared the 30% target on this task.** Its estimated cost per correct delivery fell 58.6% overall and 40%, 66.7% and 70% across the three repeats. The Claude Code comparison was inconclusive. No inference, tokens or total spend were saved. More answers passed the same exact check on the first attempt.

[Compare both clients](https://dattadhebe.github.io/agent-prompt-engineer/agents/#contract) · [Inspect the numeric results](results.json) · [Try the filter](https://dattadhebe.github.io/agent-prompt-engineer/agents/#try-json)

| Local client | Raw → pipeline passes by repeat | Total | Estimated cost per correct delivery | Decision |
| --- | --- | --- | --- | --- |
| Codex | 6 → 10, 3 → 9, 3 → 10 | 12 → 29 of 30 | $0.005630 → $0.002329 | Use only for fixed JSON object pipelines |
| Claude Code | 1 → 10, 0 → 10, 0 → 10 | 1 → 30 of 30 | $0.026325 → $0.000878 | Keep original. Two repeats lack a defined baseline cost per success |

In the ten-task set, the Claude Code aggregate would imply a 96.7% reduction. The single raw pass makes that figure unstable. The decision requires measurable savings of at least 30% and no first-pass accuracy decline in **every repeat** as well as overall. Zero-success runs have undefined cost per success. One Codex answer remained incorrect after applying the pipeline. No raw pass became a failure.

| Measured trial tokens | Fresh input | Cache reads | Cache writes | Output | Total for either consumer | Projected cost for 200 requests including warmup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex | 49,854 | 109,952 | 0 | 1,480 | 161,286 | $0.450366 |
| Claude Code | 16,535 | 33,646 | 0 | 1,547 | 51,728 | $0.175502 |

The primary comparison uses all ten tasks. A separate sensitivity check excludes all three occurrences of the ambiguous branch-name request described below. Codex then passed 10 → 26 out of 27, for 61.5% lower estimated cost per correct delivery. Claude Code passed 1 → 27, still with two undefined repeats. Neither decision changes.

## What happened with ordinary requests?

The [experimental detector](../../../profiles/delivery.mjs) checked the wording before applying the same filter. It selected none of the ten requests, leaving the original results unchanged. In an [independent check](../../../test/fixtures/raw-object-intent.json) it missed all 12 explicit requests and correctly skipped 28 unclear or unrelated ones. It remains disabled. The [automatic comparison](https://dattadhebe.github.io/agent-prompt-engineer/agents/#automatic) uses the same 60 inferences as the fixed pipeline. The two views do not count as 120 attempts.

## Try a project with a fixed output contract

Use this only for a workflow in which the receiving program always requires one raw JSON object. For general chat or mixed formats, keep your usual agent. The project installer and normal client commands are unchanged.

From the root of a trusted Git project with the [standard rules](../../../AGENTS.md) installed, use a full repository checkout, Node.js 22 or 24, Git, the native client and local Ollama. The launcher starts an isolated loopback server, so make sure `ollama` is on PATH and the model is installed. Adjust the relative path to your checkout.

```sh
node ../agent-prompt-engineer/objects.mjs codex
```

Enter an independent task, for example “Extract the product and count as a JSON object with fields product and count. The order contains 6 lamps.” Use `/exit` to finish. You can also pipe one multiline request to the command. The reply goes to standard output. Token counts and the decision go to standard error. The benchmark included a warmup. This command skips it, so a single cold request can cost more than the measured average.

The [launcher](../../../objects.mjs) compares the installed guide, client version, model, provider, tools and usage with the recorded study. It applies the fixed filter only for a qualifying configuration. Missing or mismatched evidence keeps the original reply. The Claude Code option (`claude`) currently passes replies through. Add `--raw` to bypass delivery changes, or stop using the command. It does not modify project files or change your CLI settings.

Validate the output before using it. A malformed reply, an array, multiple blocks or text outside a fence passes through unchanged. The filter cannot verify values or recover missing fields. If you already have an object-only pipeline, you can [use just the local filter](../README.md#use-in-an-existing-json-pipeline).

In a separate cold startup check, we asked for an item and quantity in a new project. Codex removed one fence and returned the exact object. Claude Code correctly kept filtering off, so the fenced reply failed the raw JSON check. These two calls tested the launcher after collection and are excluded from the comparison.

## How we checked the instructions

A network request can contain instructions that the local model never sees. In a synthetic probe we added a 192-token marker to one input location at a time and counted the complete input, including cache reads. No real project or client prompt was needed.

| Local interface | Control | Top instructions or system | Each user part, tested separately | Developer or trailing system |
| --- | ---: | ---: | ---: | ---: |
| Responses, used by Codex | 23 | 215 | 215, 215, 215 | 23 (developer) |
| Messages, used by Claude Code | 25 | 217 | 217, 217, 217 | 217 (system) |

The local render check showed both synthetic system markers and the user marker. The developer marker was absent. The [published Qwen template](https://ollama.com/library/qwen2.5-coder:7b/blobs/1e65450c3067) does not render that role. Ollama's [Responses converter](https://github.com/ollama/ollama/blob/v0.40.22/openai/responses.go#L604-L615) places top-level instructions in the opening system message. Counts and rendering establish text presence only. They cannot show which instructions a model followed or explain all the earlier failures.

For this [pinned model digest and provider version](../plan.json), the [local adapter](../../../profiles/ollama.mjs) takes only the trusted, leading Codex developer text, in order, separated by blank lines. It sends the text once as top-level instructions. It requires no existing system channel and refuses mixed roles or unfamiliar content. The two user messages containing project information and the task stay in their original role. Tools stay unchanged. We did not change ordinary Codex, Claude Code or hosted clients.

This corrects the local transport on **both** sides of this comparison. The older Codex results used a smaller context and omitted developer text. Do not compare their input counts or costs directly with these results. The new CLI requires more memory. See [local setup](../context/README.md#try-the-local-client).

## Reproduce the comparison

The [commit before collection](https://github.com/DattaDhebe/agent-prompt-engineer/commit/edc81d446a213c58412271667bf51f5b86e783e1) fixes the [ten tasks](tasks.json), [protocol](plan.json), [filter](../../../profiles/json-object.mjs), [detector](../../../profiles/delivery.mjs), client and grading code. We used the same local model, default reasoning settings and disabled shell and network tools for each consumer within a client.

1. Verify the published scores offline with `node eval/agent/delivery/run.mjs verify` from this repository. It checks the source hashes, run order, token counts, developer block count and paired outcomes. This reconstructs the estimates from numeric results. Raw replies are absent.
2. Optionally run `node eval/agent/delivery/roles.mjs` to check the local provider. This sends twelve small synthetic requests and one template check to the local service on port 11434. On a version without render-only support the last request may generate one token. These diagnostics are separate from the study and are unnecessary for normal use.
3. For a new trial use a fresh checkout with Node.js 22 or 24, Git, the [specified clients and local Ollama model](../plan.json) on PATH and no Git directory overrides. If needed, set `APE_CLAUDE_BIN` to the Claude Code executable and `OLLAMA_MODELS` to the existing library directory. Run `node eval/agent/delivery/run.mjs collect`. This makes 62 local calls and writes under the ignored `.agent-local/trials/` folder. It refuses to overwrite an earlier trial. Compare the resulting `delivery-results.local.json` with [the published measurements](results.json). Sampling can vary.

Each agent starts its own isolated loopback Ollama service with an empty cache, one lane, a 12,288-token context and ten-minute keepalive. The model stays loaded across calls. The production Claude launcher normally uses an existing service whose settings may differ. The runner verifies the model digest and context after each call. Each request gets a new read-only CLI home in the same clean project for that agent. The runner checks the project guide, original request and tool definitions, along with all three developer blocks for Codex.

Each agent runs one warmup and three rotations of the ten requests. We price each consumer independently using the [same illustrative token rates](../plan.json). Each pays its warmup once per 200 projected requests, plus all inference, cache and failed-answer costs. No tool fees, retries or extra optimizer calls occurred. Every correct delivery is a first-attempt success. The second pricing view reprices the same calls with all input uncached. The percentage change is the same in both views whenever defined because the consumers share identical usage. Hardware, engineering time and the separate research probes are excluded. There was no provider bill.

Exact grading checks keys, types and values. A separate review flagged one ambiguity in `delivery-02`. A branch name could reasonably include the word “branch”. The frozen answer omits it. We left the original grading rule in place. Thirty attempts on ten distinct requests give limited evidence about other inputs.
