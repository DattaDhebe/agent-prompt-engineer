# Can a local lookup answer a question over pasted records?

**Experimental and disabled.** The [rule](../../../profiles/table.mjs) returned the correct value for one of 12 [new questions](tasks.json) and abstained on the other 11. In a separate [60-request language check](../../../test/fixtures/table-intent.json), it answered four of 20 eligible requests correctly and left all 40 risky requests untouched.

This first version recognized too few ordinary phrasings to justify a full model comparison. It would avoid only three of 36 calls per client over three repeats. A count of avoided calls alone cannot establish cost per correct task. We stopped after the offline screen. There are no model measurements, performance claims or changes to the launcher for this experiment.

The rule checks for a single named field and a unique string identifier in pasted compact JSON. It requires exact round-trip serialization and rejects duplicate IDs, duplicate keys, unsafe integers, missing matches, positional ambiguity and unsupported instructions. It reads neither a project file nor a previous answer. Its English patterns are intentionally narrow. The three [development examples](development.mjs) all passed, but these examples overstate coverage of ordinary requests.

We [froze the candidate](https://github.com/DattaDhebe/agent-prompt-engineer/commit/18016dd9b22ffdaa4e78ef41f755ac5190d0ddbf) before running the recognition checks. To reproduce the offline decision from the repository root, run the following commands with Node.js 22 or 24.

```sh
node eval/agent/table/run.mjs audit
node --test test/table.test.mjs test/table-screen.test.mjs
```

The [plan](plan.json) defines the comparison that would be needed to claim a saving. A revised recognizer needs independent new cases. Keep these questions separate from future evidence if used for development.
