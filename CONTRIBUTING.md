# Contributing

A useful contribution shows the decision a model gets wrong and supplies a small test that would catch it. Try a different language, a boundary case, or a prompt you use repeatedly.

1. Fork the repo and create a branch. Use invented or public examples. Remove customer text, secrets, paths, account IDs and other private details.
2. For a repeatable task, copy [the reviews fixture](examples/reviews.json) to a new file. Include typical inputs, at least one exception and the expected output for each. Keep labels out of the rewrite request.
3. Run `node --test` on Node.js 22 or 24. Tests run offline. No npm install or API key is required.
4. If you have a local model, run `node optimize.mjs --model YOUR_MODEL --task YOUR_FILE`. Include both successes and failures in your pull request. Share model, settings, input and output counts, and any setup cost.

For an instruction change, explain the behavior it fixes. Update the corresponding [benchmark records](eval/README.md) with a real run. If you cannot run the model, open a draft PR and flag which records need refreshing. Keep measurement data separate from model inputs.

Reports can contain model responses and private examples. Inspect the staged diff before publishing. Files ending in `.local.json` are ignored for local experiments.
