# Plain questions and fenced JSON

**Offline preview only.** The [broader rule](../../../profiles/pasted.mjs) answered 4 of 20 [new questions](tasks.json) correctly and deferred 16. The [separate language panel](../../../test/fixtures/pasted-intent.json) was easier. It returned the right value for 27 of 40 eligible questions and deferred all 60 requests marked unsafe. A later [conversion test](../../../test/fixtures/lookup-transformations.json) found one false selection out of 50. The rule stays disabled.

The experiment [froze the rule, tasks and checks](https://github.com/DattaDhebe/agent-prompt-engineer/commit/2c4e36508ee5702f7422644e1ca745c5a6b4216f) independently of the [earlier record comparison](../records/README.md). It removes wrappers such as Markdown fences, normalizes simple references to a table and checks the answer against the original selector and value. It can accept a direct question that lacks a phrase such as “only the value.” It often defers when a question has a conversational introduction, extra context or a specialized formatting instruction.

We used the earlier table, lookup and record questions for development. Results across these studies cannot be compared as if the same questions were asked. This rule has no live cost measurement. The answers and model charges on the 16 deferred requests are unknown.

Reproduce the screen offline with Node.js 22 or 24.

```sh
node eval/agent/pasted/run.mjs audit
node --test test/pasted.test.mjs test/record-guard.test.mjs
```
