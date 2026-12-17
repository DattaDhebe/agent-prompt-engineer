# Checking a broader set of question patterns

**Keep this rule disabled.** It answered all 12 earlier [development questions](../table/tasks.json), but it deferred every one of the 16 [independent questions](tasks.json). Examples of missed phrasing included asking which shelf a book is on and asking for a value in its original script.

On [80 separate language checks](../../../test/fixtures/lookup-intent.json), it returned eight correct values from 30 eligible requests and left all 50 unsafe cases untouched. The [rule](../../../profiles/lookup.mjs) still depended heavily on specific word orders and an explicit instruction to give a bare value.

We [froze the protocol](https://github.com/DattaDhebe/agent-prompt-engineer/commit/9b55e8196cb6898f8486c9e6eee6b51f343c6e4d) before screening. With no local completions, the original and candidate would both ask the model the same 48 questions in the same order. We stopped before making those calls. This experiment has no cost or agent accuracy estimate.

Check the coverage and identical schedules offline with Node.js 22 or 24.

```sh
node eval/agent/lookup/run.mjs audit
node --test test/lookup.test.mjs test/record-guard.test.mjs
```

The later [record study](../records/README.md) used these questions for development and tested on fresh data.
