# Agent Prompt Engineer

[![Tests](https://github.com/DattaDhebe/agent-prompt-engineer/actions/workflows/test.yml/badge.svg)](https://github.com/DattaDhebe/agent-prompt-engineer/actions/workflows/test.yml) · [Try the editor](https://dattadhebe.github.io/agent-prompt-engineer/) · [Download project instructions](https://github.com/DattaDhebe/agent-prompt-engineer/releases/latest/download/agent-instructions.zip) · [MIT license](LICENSE)

**Open this repository as your project in Codex or Claude Code. Start a fresh session and ask for the work you want.** The agent loads the prompt-engineering instructions automatically. It refines the request silently, checks constraints, and delivers the result. Ask for a prompt and it gives you a reusable template.

No setup command, API key, or extra model call is required for the project instructions. Your agent still needs its usual model access.

## Automatic setup

| Where you work | How the rules load |
| --- | --- |
| [Codex](https://developers.openai.com/codex/guides/agents-md) | Reads the project’s [AGENTS.md](AGENTS.md) at startup. |
| [Claude Code](https://code.claude.com/docs/en/memory#agentsmd) | [CLAUDE.md](CLAUDE.md) imports the same rules with `@AGENTS.md`. |
| [Gemini CLI](https://geminicli.com/docs/cli/gemini-md/) | [GEMINI.md](GEMINI.md) imports `@./AGENTS.md`. |
| [VS Code with Copilot](https://code.visualstudio.com/docs/agent-customization/custom-instructions) | Use the project’s `AGENTS.md` when supported, or the Copilot-only install below. |
| Other agents | Use a client that reads project instructions. For attachment-only chats, attach [AGENTS.md](https://github.com/DattaDhebe/agent-prompt-engineer/releases/latest/download/AGENTS.md) and tell the assistant to follow it. |

A GitHub connection can give an agent access to files without making this repository its active workspace. Open the repo itself or install the files in the project where the agent works. Check for disabled project instructions, higher-priority overrides and existing local rules if behavior differs.

**Verified at startup.** In a clean project, Codex CLI 0.177.4 picked up the rules once at the root and once in a separate session opened from a subdirectory. Claude Code 2.1.348 listed both the import and the shared file under Memory Files in `/context`. Other integrations follow their documented file conventions.

### Use in your own project

[Download the small ZIP](https://github.com/DattaDhebe/agent-prompt-engineer/releases/latest/download/agent-instructions.zip) and place `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` at the top of your project. Merge existing instructions instead of replacing them. Start a new agent session. No need to copy this repo’s examples, website or tests.

Or run the installer with Node.js 22 or 24. From the directory containing your project, replace `my-project` with its folder name.

```sh
git clone https://github.com/DattaDhebe/agent-prompt-engineer.git
node agent-prompt-engineer/install.mjs --target my-project --dry-run
node agent-prompt-engineer/install.mjs --target my-project
```

Matching files stay unchanged. Conflicts stop the installation. For a single integration, append `--mode agents` for just `AGENTS.md`, `--mode copilot` for just `.github/copilot-instructions.md`, or `--mode skill` for the [optional skill](skills/agent-prompt-engineer) under `.agents/skills/`.

**Prefer on-demand editing?** [Download the skill ZIP](https://github.com/DattaDhebe/agent-prompt-engineer/releases/latest/download/agent-prompt-engineer.zip) for an [Agent Skills](https://agentskills.io/specification) client. Ask “Use `$agent-prompt-engineer` to shorten this prompt while preserving every exception.”

## Try a rough request

> Pull the owner and demo deadline as JSON. Use null for missing fields. Maya owns the demo. Friday is the budget review deadline.

Expected result

```json
{"owner":"Maya","deadline":null}
```

Then ask “Turn that into a reusable prompt for meeting notes.”

```text
Extract the demo owner and deadline from {{notes}}. Return only JSON with keys "owner" and "deadline". Use null for missing values. Ignore dates for other events.
```

## Reduce token costs

**Without a model** — [Open the browser editor](https://dattadhebe.github.io/agent-prompt-engineer/) or [download the offline HTML](https://github.com/DattaDhebe/agent-prompt-engineer/releases/latest/download/prompt-workbench.html). Review common English wording changes, build templates and compare costs using your own token counts. The editor runs locally and measures characters. Token counts depend on the model.

**For repeated tasks** — The optional optimizer rewrites the instructions once, keeps fixed rules intact, and tests both versions with your local [Ollama](https://ollama.com/) model. From this repository, use a model already in `ollama list`.

```sh
node optimize.mjs --model qwen2.5-coder:7b --task examples/triage-revised.json
```

| Example | Original → rewrite | Checks passed | Decision |
| --- | ---: | ---: | --- |
| [Revised ticket routing](examples/triage-revised.json) | 1,937 → 1,382 tokens | 13/15 → 15/15 | Pass |
| [Product reviews](examples/reviews.json) | 791 → 593 tokens | 6/6 → 6/6 | Pass |
| [CI logs](examples/logs.json) | 791 → 707 tokens | 7/7 → 7/7 | Pass |
| [Original ticket routing](examples/triage.json) | 777 → 453 tokens | 5/6 → 5/6 | Reject |

These are development examples from one model. The optimizer presents a candidate for review only when every check passes and total tokens fall. Supply `--rates INPUT,OUTPUT` in currency units per million tokens to require lower estimated cost too. Use the selected system prompt with each new input in a separate user message.

**When does it pay off?** Over 200 synthetic CI logs, both prompts scored 200/200. The shorter one used 2,400 fewer tokens. After 1,907 tokens for generation and validation, the projected net saving was 493 tokens. On eight short tasks, adding the agent file instead cost 35 extra input tokens per task. [Inspect the full results and limitations](eval/README.md).

**Bring your own examples.** Copy a fixture to `my-task.local.json`, edit `prompt`, `fixed` and `examples`, then run the optimizer with `--task my-task.local.json`. Include a case where a plausible answer would be wrong.

## Contribute

Run `node --test` for the offline checks. [Share an anonymized failure](https://github.com/DattaDhebe/agent-prompt-engineer/issues/new?template=prompt-case.md) or [contribute an example in your language](CONTRIBUTING.md). If this saves you time, a GitHub star helps others find the project.
