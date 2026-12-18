# Reduce the cost of correctly completed agent tasks

Make prompt engineering automatic for anyone using a coding agent. Set up a project once, then describe the change in ordinary language. The agent should find the relevant code, preserve constraints, implement the change and check the result without asking the user to write a prompt template or invoke a skill.

Support every coding agent through its native project rules or the same short, portable instruction. Where a client cannot persist instructions, offer a one-session copy. Keep setup local, reviewable and reversible. No extra model call should be needed to interpret the request.

**Target a 30% reduction in cost per successful task, with 50% as the stretch goal.** Match or improve first-attempt accuracy for each supported agent and workload. These are targets. The [existing measurements](eval/README.md) cover narrower tasks and do not establish an end-to-end saving.

## Work in order

1. **Measure a baseline.** Freeze representative held-out tasks, pass criteria, run counts and expected reuse volume. Include code fixes with executable tests, extraction and classification with exact answers, and open-ended requests with a review rubric. Keep these cases separate from prompt tuning.
2. **Automate routine requests.** Identify the task, load only the relevant instructions and keep reusable context stable for caching. Preserve project rules and user constraints. If the task is ambiguous or a rewrite fails a check, keep the original request. Verify activation once per fresh session for each client. Start with Codex and Claude Code. Label support based on documented file conventions separately from verified activation.
3. **Reduce repeated work.** Test local repository learning and detection of repeated failures separately. Evaluate optional model routing and feedback-driven prompt revisions only after the same-model comparison. Keep private examples local and make each optimization reversible.
4. **Publish the evidence.** Run the offline suite, document reproducible comparisons and publish verified changes to the open-source repository and demo. Show failures and regressions alongside improvements. Never publish private prompts or logs.

## Decide whether the goal is met

For coding tasks, include the project rule itself, file reads, searches, test output and every repair in the comparison. Check the requested behavior and regressions with executable tests. A smaller prompt alone does not establish savings.

Compare each agent with and without the optimizer on the same held-out tasks. Match the model, version, reasoning settings, tools, starting project state and cache conditions. Repeat trials and report the number of attempts, variation and results per workload.

- **Cost per success** = total spend across all attempts divided by correctly completed tasks. Count setup once at the declared volume. Include the optimizer's calls, input, output, cache reads and writes, tool charges, failures, retries and fallback work without double counting.
- **Savings** = 1 − optimized cost per success ÷ baseline cost per success. Report zero-success runs as failures and their cost per success as undefined. Separate measured bills from estimates based on token rates.
- **Accuracy** = tasks passing on the first attempt divided by tasks attempted. Report eventual success separately so retries cannot hide regressions.

Claim the target only where savings reach at least 30% and first-attempt accuracy holds or improves. Report results separately for every tested client and workload, flag inconclusive comparisons and retain the original behavior wherever the checks fail.
