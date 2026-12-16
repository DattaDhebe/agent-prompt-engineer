# Agent Prompt Engineer

[![Tests](https://github.com/DattaDhebe/agent-prompt-engineer/actions/workflows/test.yml/badge.svg)](https://github.com/DattaDhebe/agent-prompt-engineer/actions/workflows/test.yml) · [MIT license](LICENSE) · [Benchmark data](eval/README.md) · [Examples](examples)

Give your agent a rough request. It refines the task silently and delivers the result. Ask for a prompt instead and it writes one you can reuse.

**For repeated work, optimize once and reuse the shorter prompt.** On 200 synthetic CI logs, both versions returned 200 correct answers. The rewrite used 10.7% fewer tokens per batch. After the cost of generating and testing it, the projected saving over 200 uses was 493 tokens. [See what failed, too.](eval/README.md)

## Start with one file

[Download AGENTS.md](https://github.com/DattaDhebe/agent-prompt-engineer/releases/download/v0.1.0/AGENTS.md) · [Download the skill ZIP](https://github.com/DattaDhebe/agent-prompt-engineer/releases/download/v0.1.0/agent-prompt-engineer.zip) · [Read the instructions](AGENTS.md)

- **Project agents** — Put `AGENTS.md` at the root of a workspace that loads it. If you already have project instructions, merge the relevant lines.
- **Chat assistants** — Attach that file and say “Follow AGENTS.md for this conversation.” Attaching a repository alone may only make it searchable.
- **On demand** — Unzip the download and copy [the skill folder](skills/agent-prompt-engineer) into the skills directory of a compatible [Agent Skills](https://agentskills.io/specification) client. Try “Use `$agent-prompt-engineer` to shorten this prompt while preserving every exception.”

Choose one approach. Loading the whole repository consumes extra context. For a short, clear one-off request, skip the extra instructions if token cost is your priority.

### Try it

**You ask**

> Pull the owner and demo deadline as JSON. Use null for missing fields. Maya owns the demo. Friday is the budget review deadline.

**Expected result**

```json
{"owner":"Maya","deadline":null}
```

**Then ask** “Turn that into a reusable prompt for meeting notes.”

```text
Extract the demo owner and deadline from {{notes}}. Return only JSON with keys "owner" and "deadline". Use null for missing values. Ignore dates for other events.
```

## Test a shorter prompt locally

The optional command-line tool uses Node.js 22 or 24 and a running [Ollama](https://ollama.com/) instance. It needs no npm packages or API key. Pick a local model already shown by `ollama list`.

```sh
git clone https://github.com/DattaDhebe/agent-prompt-engineer.git
cd agent-prompt-engineer
node optimize.mjs --model qwen2.5-coder:7b --task examples/reviews.json
```

The tool rewrites the instructions once, keeps your fixed rules intact and compares both prompts on every example. It prints a candidate for review only when **every check passes** and total tokens fall. It never edits your project. Use the resulting prompt as the system message and send each new input as a separate user message.

| Example | Original → rewrite | Checks passed | Decision |
| --- | ---: | ---: | --- |
| [Product reviews](examples/reviews.json) | 791 → 593 tokens | 6/6 → 6/6 | Pass. Estimated break-even at 56 uses. |
| [CI logs](examples/logs.json) | 791 → 707 tokens | 7/7 → 7/7 | Pass. Estimated break-even at 159 uses. |
| [Ticket routing](examples/triage.json) | 777 → 453 tokens | 5/6 → 5/6 | Reject. A message changed the routing decision. |

These totals cover the example calls. The [full report](eval/README.md) includes the cost of rewriting and validation. To estimate cost at your own prices, append `--rates INPUT,OUTPUT` in currency units per million tokens. A more expensive output can outweigh input savings.

**Bring your own task.** Copy an example to `my-task.local.json`, edit `prompt`, `fixed` and `examples`, then pass it with `--task my-task.local.json`. Include a case where a plausible answer would be wrong. Run `node --test` for the offline test suite.

## Help improve the examples

[Share an anonymized failure](https://github.com/DattaDhebe/agent-prompt-engineer/issues/new?template=prompt-case.md) or [contribute a task in your language](CONTRIBUTING.md). If this saves you time, a GitHub star helps other people find it.
