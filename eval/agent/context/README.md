# Choosing project references for one local task

This experiment asks whether an agent can answer more cheaply when a project already has a handbook covering several kinds of work. A local selector can omit sections that the project owner explicitly marked as optional. It preserves the request, the shared rules and the entire selected section. It never rewrites files in the customer's project.

The [interactive comparison](https://dattadhebe.github.io/agent-prompt-engineer/agents/#context) uses two native clients with one local model. The results cover independent, read-only tasks in a fresh session, including returning a repaired JavaScript function. They do not establish savings for live repository edits, warm models, hosted services or unrelated projects.

## Results

**Historical Codex limitation.** The local provider received the project guide and request, but this model template omitted Codex developer messages. The [new local adapter and role check](../delivery/README.md#how-we-checked-the-instructions) address that omission. The original Codex counts below cannot establish a saving with all instructions present.

**Keep the full guide on this setup.** Each client made 36 complete attempts per setup, plus one warmup per setup. All recorded calls had zero cache reads and writes. The observer confirmed the project guide, original request and tool definitions. The selector found the correct section for seven of twelve requests, kept the full guide for five and chose no wrong sections on this small suite. All 36 distinct writing answers were graded without identifying the client or setup. One met all four criteria.

| Client | Workload | Shortened out of 9 | First passes, full → scoped | Input tokens, full → scoped |
| --- | --- | ---: | ---: | ---: |
| Codex | Code repairs | 0 | 0 → 0 | 14,631 → 14,625 |
| Codex | Extraction | 9 | 1 → 0 | 14,901 → 9,429 |
| Codex | Classification | 6 | 0 → 0 | 14,076 → 10,506 |
| Codex | Writing | 6 | 0 → 0 | 14,157 → 10,533 |
| Claude Code | Code repairs | 0 | 0 → 0 | 22,623 → 22,611 |
| Claude Code | Extraction | 9 | 0 → 0 | 22,875 → 17,424 |
| Claude Code | Classification | 6 | 0 → 1 | 22,071 → 18,498 |
| Claude Code | Writing | 6 | 0 → 1 | 22,137 → 18,501 |

In the [completed trials](results.json), Codex used 57,765 → 45,093 input tokens and 3,279 → 3,120 output tokens. Claude Code used 89,706 → 77,034 input and 2,385 → 1,936 output. Every workload had at least one setup with zero successful tasks. Savings per success are undefined for all eight comparisons. The three individual passes occurred in the second repeat. No wrong answer was retried.

An independent review found no incorrect expected values in the 22 code tests or six exact-answer tasks. Of 36 classification replies, 23 fell outside the allowed labels and 12 chose an incorrect valid label. The [JSON filter](../../../profiles/json-object.mjs) could unwrap 24 of 36 extraction replies, but none of those objects matched the answer key. These were separate diagnostics and did not change the grades.

Windows interrupted cleanup between the 11th and 12th recorded Codex calls. We resumed at the first unrecorded slot. The 12th slot was a code repair. We cannot tell whether there was additional inference before the interruption. The dashboard shows costs for recorded calls and flags the affected comparison and the overall Codex calibration charge as inconclusive.

The [independent language probes](../../../test/fixtures/intent.json) uncovered four false selections in 45 requests. The original selector chose nine sections correctly and kept 32 requests unchanged. It incorrectly selected code three times and classification once. Both routes are disabled for private deployments. These probes measure request recognition alone. The stricter deployment checks were added afterward and need fresh evaluation before making accuracy claims.

## Try the local client

Use a full checkout of this repository on Node.js 22 or 24. You need Git, local Ollama with `qwen2.5-coder:7b` installed and the native CLI you want to run. If `claude` is outside PATH, set `APE_CLAUDE_BIN` to its executable. Run from the root of a project you trust, replacing `../agent-prompt-engineer` with the path to your checkout.

```sh
node ../agent-prompt-engineer/local.mjs codex
node ../agent-prompt-engineer/local.mjs claude
```

Choose one client. Type a task in ordinary language and press Enter. Each line starts a new independent session. Use `/exit` to finish. Pipe a complete task on standard input for multiline requests. The answer goes to stdout. A status line on stderr tells you whether the guide was shortened. Append `--full` to keep the original context for the entire invocation.

The launcher uses a fresh CLI home, a temporary loopback connection and read-only settings. It keeps shell and network tools disabled, requests one local inference and never grants project or hook trust. Claude Code print mode can read project settings, so this runner refuses projects with `.claude/settings.json`. The launcher does not change your usual Codex or Claude Code command, device login or API provider settings.

Claude Code connects to your running service on `127.0.0.1:11434`. Codex starts a separate `ollama serve` process on loopback for the duration of the command. Make sure `ollama` is on PATH and that the process can read the existing model library. For a custom library, set `OLLAMA_MODELS` to its directory. This process uses a 12,288-token context so the developer instructions fit. It can require more memory if you already have a model loaded elsewhere. The launcher disables Git transfers in the isolated Codex process to avoid background catalog fetches. This restriction leaves your normal Git configuration unchanged.

For the [tested model digest and Ollama version](../plan.json), the Codex adapter places the leading developer text in the provider's instructions field. It never promotes project or request text. It rejects unfamiliar layouts on that runtime. Other versions pass through with a warning and have unverified role support. This transport change also applies with `--full`. Old calibration decisions no longer match the updated launcher. Since calibration requires a cold model, later requests during the ten-minute keepalive keep the full guide.

Inspect each answer before using it. During a separate startup check, the local model in Codex printed a tool request as text instead of answering a simple question. The launcher does not execute tool descriptions in replies. A Claude Code check with the three examples below also failed all nine raw JSON deliveries in each setup. Calibration kept the original guide. These functional checks are outside the frozen comparison.

**Full context is the default.** The launcher needs passing local measurements before it can omit anything. It does not assume a result from another project applies to yours. If your guide is already short, keep it as it is.

## Mark only optional material

Keep all mandatory instructions, exceptions, security rules and shared definitions outside the markers. In your existing root `AGENTS.md`, surround independent reference sections with headings like these. Mark at least two sections. See the [complete synthetic example](guide.md).

```md
Keep ticket IDs exactly as entered.

## Optional reference (extraction)
Incident reports use UTC when an explicit time zone is available.
## End optional reference

## Optional reference (writing)
Use the customer’s name for their inbox. The chat panel adds the signature.
## End optional reference
```

The four section names are `code`, `extraction`, `classification` and `writing`. For this isolated comparison, Claude Code needs a root `CLAUDE.md` containing only `@AGENTS.md`. Leave existing local rules in place if the setup differs. Additional instruction sources, overrides and imports can prevent activation. Do not remove project safeguards to make the test run.

## Check your own project before enabling selection

Use synthetic, trusted requests with reviewed answers. Use the same agent versions, model digest and runtime as [the base plan](../plan.json). Calibration starts a separate loopback Ollama process with cloud features off, no shared prompt cache and one request at a time. The runner never downloads a model. It must be able to read the installed model library. Set `OLLAMA_MODELS` to that directory if your service uses a different location.

Prepare a private JSON array in a file ending in `.local.json` outside version control. Each case needs a unique `id`, a `workload`, a distinct `request` and the expected result. Include exactly three fresh examples for each workload you want to check. Keep them separate from any examples used to prepare your guide.

| Workload | Additional field | Passing result |
| --- | --- | --- |
| `extraction` | `expected` object | Raw JSON with matching keys, values and types |
| `writing` | `rubric` array of four strings | All four criteria pass a blind review |
| `classification` | `expected` string | Exact case-sensitive label |
| `code` | `tests` array of input and expected value pairs | A JavaScript function named `solve` passes every test |

An example for extraction in a guide with relevant incident conventions follows.

```json
[
  {"id":"one","workload":"extraction","request":"Extract the incident ID as raw JSON with only key id. Source: Incident ID R-03.","expected":{"id":"R-03"}},
  {"id":"two","workload":"extraction","request":"Extract the confirmed count as raw JSON with only numeric key count. Source: 0 affected.","expected":{"count":0}},
  {"id":"three","workload":"extraction","request":"Extract the recovery time as raw JSON with only key end. Use null for unknown times. Source: Recovery is expected tomorrow.","expected":{"end":null}}
]
```

Run these commands with the agent you intend to use and your expected future volume per workload. Here the volume is 200. Collection requires 18 local inferences per workload and two warmups per agent. It saves checkpoints for the same guide, cases, version and volume. New calibration inputs create a separate directory. An interrupted private call with unverifiable token use cannot authorize selection.

```sh
node ../agent-prompt-engineer/calibrate.mjs collect claude cases.local.json 200
node ../agent-prompt-engineer/calibrate.mjs score claude
```

If writing is included, run `node ../agent-prompt-engineer/calibrate.mjs blind claude` **before** scoring. The command prints a review file location. Have a reviewer fill in only the four-digit `checks` fields in rubric order. Use 1 for pass and 0 for fail. Keep the reviewer blind to costs, pairing and trial order.

Scoring code repairs executes synthetic model output in a restricted Node process. Use only trusted test cases in an appropriately isolated environment. The [grader](../code-grade.mjs) cannot safely contain hostile code. An optional `"preserveInput": true` on a test checks that the JSON input still has its original value after the function returns. The frozen study checked return values alone. None of its code answers passed.

The calibration check charges every call from both setups, including failures, once against projected future work. Each workload must independently cover this entire expense. The full-guide alternative requires no calibration. The client may enable a section only if it preserves first-attempt accuracy and reduces estimated cost per correct task by at least 30% overall and in all three repeats. Known false matches on independent intent checks also block activation. The current selector has false matches for code and classification, so those two sections stay off. When no eligible request can use a section, collection exits before inference.

The launcher checks the project, instructions, CLI version, model, tool definitions, selector and cold-cache condition again. It uses a stricter request check than the original experiment. Two local intent checks have to agree, and the guide must appear in a recognized native instruction block. The selector is a heuristic for English requests. Always keep essential rules outside optional sections.

To turn selection off for the project and agent, run `node ../agent-prompt-engineer/calibrate.mjs disable claude` or the equivalent Codex command. This preserves your local measurements. Cases, answers, reviews and the activation record are under `.agent-local/trials/projects/` in the **tool checkout**, which Git ignores. Keep those files private. The public results contain only synthetic IDs, hashes, choices, grades and usage.

## Reproduce the published comparison

The [frozen design](plan.json), [guide](guide.md) and [12 requests](tasks.json) specify the comparison. The [pre-collection commit](https://github.com/DattaDhebe/agent-prompt-engineer/commit/4dc3388c423037cc2d7a177b0168f1ba9feda24c) contains the original client. The current CLI adds a terminal interface and a private calibration check. The published experiment still uses the original topic arrays independently of local activation settings.

Each trial starts in a fresh Git directory with the same files in each arm. A loopback observer checks that the client loaded the whole guide and the exact task before any change. It verifies the resulting guide hash and tool definitions. The experiment alternates the first arm, checks that no models are loaded before each call, and requires zero cache read and write tokens. One warmup on each side counts once per 200 requests. The separate calibration projection assigns the entire cost of the client's trial set to the optimized side. All prices are estimates using [the base rates](../plan.json). They exclude hardware costs, reviewer time and software development.

```sh
node eval/agent/context/run.mjs
node eval/agent/context/report.mjs blind
node eval/agent/context/report.mjs score
node eval/agent/context/intent.mjs
```

Fill in `.agent-local/trials/context-review.local.json` between blind and score. Keep the working data private. The public exporter checks the numeric records and reconstructs each decision from them. It cannot regrade responses that were omitted for privacy.
