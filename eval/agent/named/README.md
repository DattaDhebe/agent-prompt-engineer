# Named document preflight

**Stopped before inference. The selector stays disabled.** We froze the
[study plan](plan.json) at `15b683d3d60a7db506afbe9ce2e6791a86c8a111`
to test whether attaching one approved document could reduce cost per
successful task in Codex and Claude Code.

| Preflight check | Result |
| --- | --- |
| Held-out projects | 0 selections across 16 tasks, including 0 of 6 that needed a document |
| Separate intent audit | 18 of 32 requested documents selected correctly, 14 missed, 0 wrong |
| Controls requiring no attachment | 2 unwanted selections in 48 controls. The plan allowed none. |

On every held-out task, the short role and the short role with attachment
would have sent identical inputs. Running them could measure variation
between sessions but could not isolate the effect of attaching a document.
The unwanted selections also disqualified both attachment comparisons.

We ran none of the 288 planned sessions, including the standard and
short-role baselines. **Savings are unknown.** A 0% result would require
measured costs and successful completions in both setups. Neither client
has cost or first-attempt accuracy results from this study.

Reproduce the checks offline from the repository root with
`node --test test/named-stop.test.mjs`. The test verifies the frozen inputs,
selection counts and eligibility decision without starting either client.
