# Choosing the short role for individual requests

[Initial selection rules](https://github.com/DattaDhebe/agent-prompt-engineer/commit/5af842f59ea9801245eb6ed892d49821e9fbadb4) · [Comparison design](design.json)

The previous [4B study](../revision/README.md) found that the short role helped with extraction and classification. It applied the same role to every request. An automatic selector needs its own evaluation, including the requests it leaves unchanged.

## First screen

We checked the [selector](../../../profiles/local-task.mjs) on 889 development requests and then ran it on [128 independent examples](../../../test/fixtures/intent-local.json). The fresh panel contains 16 eligible examples per task and 64 controls. A wrong choice means changing an unsupported request or assigning the wrong task. A missed request keeps the original instruction.

| Task | Recognized / 16 | Wrong | Examples of mistakes |
| --- | ---: | ---: | --- |
| Code | 12 | 2 | The user also wanted a table or complexity analysis. |
| Extraction | 13 | 2 | One request explicitly rejected JSON. The other needed the last answer. |
| Classification | 5 | 2 | Two age rules overlapped. A weight policy was absent. |
| Writing | 9 | 3 | The word limits conflicted, the user was asking about a request or a reference was missing. |

All four categories failed before inference. **No agent calls ran with this selector.** It has no cost or answer accuracy result.

## Second screen

We moved all 1,017 examples to development and added [a separate check for a single output and concrete evidence](../../../profiles/evidence-task.mjs). The [new panel](../../../test/fixtures/evidence-intent.json) has another 128 independently written requests. The same [predeclared rules](design.json) apply, including disabling any task family with a wrong choice. The previous suite had never been sent to a model. Independent review clarified that one code limit applies to inputs and that equivalent divisions count in the map exercise. The tests and expected results stayed the same.

The [second frozen screen](https://github.com/DattaDhebe/agent-prompt-engineer/commit/4b94eed9cc266d22eba05d6f3507d4c248620c97) also failed all four categories. It made no wrong choices on 1,017 development examples, then made five on the independent panel. These two screens used different requests, so their error counts do not establish a head-to-head improvement.

| Task | Recognized / 16 | Wrong | What was missing or contradictory |
| --- | ---: | ---: | --- |
| Code | 10 | 1 | The holiday schedule still needed a decision. |
| Extraction | 11 | 2 | The receipt lacked verified fields. Another request required and prohibited the same key. |
| Classification | 3 | 1 | There was no way to tell which fitting was copper. |
| Writing | 2 | 1 | The invitation needed an unconfirmed time and address. |

**Both policies stayed off.** No calls, costs or answer grades are attributed to either selector. The [separate fixed-role experiment](../lean/plan.json) uses the same 32 ungraded tasks with no task selector.

To reproduce both language checks from the repository root without a model, use Node.js 22 or 24.

```sh
node --input-type=module -e "import {screen} from './eval/agent/local/screen.mjs'; console.log((await screen()).audit)"
node --input-type=module -e "import {screen} from './eval/agent/local/evidence.mjs'; console.log((await screen()).audit)"
```
