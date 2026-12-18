# Can both agents receive a reminder to read a named file?

**Both clients received the reminder when the hook selected it. The selector failed the audit.** It missed five of eight writing requests and activated once on a control. The hook stays out of project setup.

In the [previous 384-session comparison](../steady/README.md), no guide activated on the nine non-code projects that required a file. Here we tested one independent decision. Does the request explicitly ask the agent to use one local source? The [hook](../../../profiles/file-cue.mjs) can add a short, fixed reminder without choosing a role or deciding the response format.

## What reached the clients

Each of 72 new synthetic requests ran once in a fresh Codex session and once in a fresh Claude Code session. The observed reminder counts matched for all 72 pairs. The following counts are per client.

| Request | Total | Reminder | Unchanged |
| --- | ---: | ---: | ---: |
| Extraction | 8 | 6 | 2 |
| Classification | 8 | 5 | 3 |
| Writing | 8 | 3 | 5 |
| Fact lookup | 8 | 5 | 3 |
| Controls | 40 | 1 | 39 |

The [frozen plan](https://github.com/DattaDhebe/ape/blob/08ffe944a3359aced105aa167ae05a701956bb6c/eval/agent/cue/plan.json) required at least four selections in every positive group and zero on controls. The selector recognized 19 of 32 intended requests. It sometimes treated a normal word in a document question as a file operation. For example, asking for a gate code can trip the programming exclusion. It missed requests that joined reading and drafting in one sentence. It added a reminder to a control asking for two formats. We retained all outcomes and stopped before an inference comparison.

A rejecting local server checked initial model requests. No model generated answers, no project tools ran and no token usage was measured. These 144 sessions establish whether a client received a reminder. They cannot establish successful file reads, accuracy or cost per success. The two clients used the same classifier, so this is one test of 72 distinct requests.

## How activation was verified

- Both agents ran the same standalone Node module on `UserPromptSubmit`. On a match, the module emits one constant `additionalContext` string. On a miss, it emits nothing. It does not interpolate the path or question, read the document, store the event or call a model.
- Each synthetic Git project and client home was newly created. The local server checked the original request and existing project rule appeared once, the expected reminder appeared exactly once or was absent, native coding tools were present, and the synthetic file marker was absent.
- Five separate preflight sessions included an unreviewed Codex control and one positive and one negative case per client. Codex skipped the unreviewed command. The test modeled prior approval in a disposable configuration by checking the script digest, complete definition, source, command and local client hash. It then verified the same command had reviewed status. No real project trust or user settings changed.
- These checks used Codex CLI 0.177.4 and Claude Code 2.1.351 in noninteractive mode. They did not test a person's interactive onboarding or other versions. Review the [Codex hook trust requirements](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks) and [Claude Code hook behavior](https://code.claude.com/docs/en/hooks#userpromptsubmit) before experimenting with any project hook.

## Reproduce

Run from the repository root. These offline commands validate the [request set](../../../test/fixtures/file-intent.json), selector and [observations](observations.json) without launching either client.

```sh
node eval/agent/cue/audit.mjs audit
node eval/agent/cue/audit.mjs verify
node --test test/file-cue.test.mjs test/cue-evidence.test.mjs
```

For fresh native checks use Node 24, Git and the exact client versions above. Run in a trusted checkout after reviewing the test code. The first command runs just the five preflights. The second includes those checks before the 144 audit sessions.

```sh
node eval/agent/cue/activation.mjs
node eval/agent/cue/audit.mjs collect
```

Collection writes a new private `.agent-local/trials/file-cue.local.json` ledger and refuses to overwrite it. The public observations contain only the plan digest, client, zero-based index into the synthetic set and presence of the reminder. The offline verifier recomputes expected selections. Rechecking actual hook delivery requires the native test.
