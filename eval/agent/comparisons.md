# What other agent optimizers actually measured

Reviewed 17 December 2026. Use these studies to choose experiments. Models, workloads, prices, success criteria and reuse differ. None establishes a saving for [this project](README.md).

## Cost per solved coding task

The [Dasein leaderboard](https://github.com/daseinlabs/code-compression-bench#leaderboard) reports 100 SWE-bench Verified issues with headless Claude Code and Sonnet 4.6. The [method](https://github.com/daseinlabs/code-compression-bench#method) uses official Docker tests and estimates cost from observed usage including cache reads, writes and subagent calls.

| Setup | Solved | Estimated cost per solve | Change |
| --- | ---: | ---: | ---: |
| Standard | 57/100 | $2.58 | — |
| Parsec | 62/100 | $1.45 | −44% |
| Caveman | 58/100 | $2.05 | −21% |
| RTK | 54/100 | $3.07 | +19% |

Parsec cleared the numerical target **in that comparison**. Dasein sponsored and ran the benchmark. The July comparison records only the latest complete run for each setup and omits the CLI version. The table cannot establish repeatability.

A [separate Claude Code experiment, Table 10](https://arxiv.org/pdf/2607.12161#page=15), compared 712 executions per setup across 103 tasks, seven repositories and three models. Its baseline passed 685/712. Repeated executions of the same task contribute to those counts.

| Tool | Passes | Billed cost per success relative to baseline | 95% interval |
| --- | ---: | ---: | ---: |
| RTK 0.44.1 | 686/712 | 0.968× | 0.937–1.004× |
| Experimental RTK-ML | 694/712 | 1.051× | 1.006–1.100× |
| Headroom 0.27.0 | 696/712 | 1.464× | 1.397–1.531× |

RTK's interval includes no change. RTK-ML removed [38.4% of estimated raw tool-output tokens](https://arxiv.org/pdf/2607.12161#page=13) while billed cost per success rose 5.1%. A shorter tool response alone tells us little about later model calls or cache costs.

## Cost per attempt and first-pass accuracy

[TokenEconomizer](https://github.com/microsoft/TokenEconomizer) learns repository hints, prunes tools and intervenes when work repeats. The [paper, Table 1](https://arxiv.org/pdf/2610.22732#page=8), evaluates 277 SWE-Bench issues in six repositories with three seeds. Mean cost includes cached input and the controller's own calls. The authors report **cost per attempted task**. The table describes their tested configurations. Plugin defaults can differ.

| Client and model | Change in mean cost | Pass@1 |
| --- | ---: | ---: |
| Codex · GPT-5.6 Sol | −26.1% | 80.1% → 81.7% |
| Claude Code · Sonnet 5 | −23.6% | 74.7% → 76.0% |
| Claude Code · Opus 4.8 | −30.9% | 74.0% → 73.0% |
| Claude Code · Opus 4.8 with RTK added | −33.2% | 74.0% → 74.8% |

Opus alone would fail our accuracy requirement. To test this approach here, separate repository learning from repeated-failure detection, count each extra call and check for losses in every repeat. The local read-only benchmark cannot evaluate tool pruning.

## Prompt tuning and reuse

[CROP, Table 3](https://aclanthology.org/2026.aacl-long.45.pdf#page=8), compares shorter reasoning prompts with chain-of-thought on GSM8K math problems. With Gemini 2.0 Flash and Gemini 3.1 as optimizer, mean output fell from 198.4 to 50.0 tokens and accuracy fell from 95.3% to 93.4%. With Qwen2.5 7B and DeepSeek as optimizer, output fell from 123.4 to 21.3 tokens and accuracy rose from 90.2% to 91.1%.

The authors' [Gemini estimate, Table 8](https://aclanthology.org/2026.aacl-long.45.pdf#page=18), puts tuning at $2.18 and output savings at $0.00006 per query. At our 200-task volume that would save $0.012 in output, leaving about $2.17 of tuning cost unrecovered, even before accounting for mistakes. This is why a prompt revision needs a declared reuse volume and a fresh accuracy check.
