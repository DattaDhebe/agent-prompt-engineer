# Interrupted collection and supplemental plan

The [original plan](plan.json) was frozen at [e5e7beb](https://github.com/DattaDhebe/ape/commit/e5e7beb3d91446d4fc49682e5e93633a3b9a5b5e). Collection stopped after 80 completed sessions and one interrupted attempt. No grades were computed before this supplement.

In block 6, Claude Code with Standard began the first repair in repeat 1. Two calls returned verified usage. The local inference request then timed out before the adapter obtained final usage. The first two calls had 2,097 fresh input tokens, 2,080 cache reads and 132 output tokens in total. A further request was attempted. Its execution and charge are unknown. There is no completed answer or tool ledger for this attempt.

## Rules for the remaining sessions

Keep all primary files untouched. Count the interrupted attempt once as a failure. The supplement classifies the missing usage as `no-final`. The original meter did not return that category. Charge both confirmed calls, leave the rest unknown, and withhold cost per success and savings for any affected bill. Mark the Claude Code comparisons involving Standard inconclusive for repeat 1 and pooled across each workload. Neither can qualify.

[Collect separately](supplement.mjs) only the remaining 207 sessions under the same model, settings, task order, isolated client homes, tools, price assumptions, blinded grading and decision rule. Start the 15 remaining tasks in block 6 with a cold cache, breaking that block's cache history. The twelve later blocks retain their original schedule. On any further inference timeout apply the same accounting and stop that cache segment. Do not retry a started attempt. Stop on other infrastructure errors.

A combined report must disclose the interruption and the supplemental collection. Keep Standard → Short + file, Standard → Short and Short → Short + file separate. Never label this a completed uninterrupted primary run. For a new independent replication, use the original collector in a clean checkout. The supplement accepts only the observed boundary.
