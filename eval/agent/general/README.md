# Can a learned selector recognize more requests?

**More matches, too many incorrect changes.** The classifier improved recognition from 26 to 47 of 64 eligible requests on a direct comparison. It still made two incorrect selections. After we added safeguards, a fresh screen caught at least one error in every task family. The runner disabled all four families before inference.

[Open the selector preview](https://dattadhebe.github.io/agent-prompt-engineer/agents/#dispatch) · [Read the protocol](plan.json) · [Check the local model](../../../profiles/intent-model.mjs)

## Compare on the same requests

We fitted four logistic classifiers on 633 public language examples. Each one scores 26 properties of the request, including whether it supplies a function, possible labels, source content or a writing brief. The [training script](../dispatch/transfer.mjs) uses no graded task cases, client replies or private project data.

The next [128 examples](../../../test/fixtures/intent-transfer.json) include 16 eligible cases per task family and 64 controls. “Wrong” counts an unsupported or incorrectly routed request. Abstaining on a supported task is a miss. A correct selection says nothing about the eventual answer.

| Task | Fixed rules · correct / 16 | Learned · correct / 16 | Fixed rules · wrong | Learned · wrong |
| --- | ---: | ---: | ---: | ---: |
| Code repair | 4 | 11 | 0 | 0 |
| Extraction | 9 | 12 | 0 | 0 |
| Classification | 4 | 9 | 0 | 0 |
| Writing | 9 | 15 | 2 | 2 |

Both approaches treated a request for three invitations as one draft. The [fixed rules](../dispatch/README.md) also tried to use a launch brief in a shared drive. The learned selector accepted a task that depended on a private analytics dashboard. Both require information the read-only agent cannot access. These errors also limit what the earlier fixed-rule trial can establish.

## Check the added safeguards on new examples

We left the fitted weights unchanged, added [checks for external context, multiple outputs and ambiguous instructions](../../../profiles/independent.mjs) and treated the first 761 examples as development data. The [final panel](../../../test/fixtures/intent-generalization.json) contains another 128 requests with the same class counts. Results below are before disabling any task family.

| Task | Recognized / 16 | Incorrect selections | Why it should have abstained |
| --- | ---: | ---: | --- |
| Code repair | 11 | 1 | The required return value was in a missing requirements document. |
| Extraction | 15 | 1 | A placeholder occupied the space where the receipt should have been. |
| Classification | 7 | 2 | One request needed an escalation matrix and the other unpublished rules. |
| Writing | 11 | 2 | A private complaint was absent. A different request asked for a paragraph and a separate list of endings. |

All six mistakes came from controls. With no eligible family left, the two planned setups would have been identical. The [preflight check](run.mjs) stops the collector before it starts either agent. **Zero agent calls ran in this study.** The planned [repairs](code.json), [exact-answer requests](exact.json) and [writing cases](writing.json) were left ungraded in this study. A [separate fixed-role comparison](../revision/README.md) subsequently used those cases without this classifier. There is no cost comparison or accuracy claim for this classifier. The regular launcher is unchanged.

## Reproduce offline

Use Node.js 22 or 24 at the repository root. No agent, credentials or model download are required.

```sh
node eval/agent/dispatch/transfer.mjs
node eval/agent/general/run.mjs audit
node --test test/general.test.mjs
```

The audit checks the frozen sources, distinct language examples, separation from the 32 unused agent cases and per-family decisions. The tests verify JSON round-tripping of the local coefficients and the stop before inference.
