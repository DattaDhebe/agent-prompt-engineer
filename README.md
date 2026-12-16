# Agent Prompt Engineer

Give an AI agent a rough request. It can turn that request into a precise prompt and use it to complete the task, or hand you the prompt to reuse. The goal is to reduce manual prompt writing and token use while preserving accuracy.

## Use it with an agent

Open this repository as the workspace for an agent that loads [AGENTS.md](AGENTS.md). If your agent only sees attached files as context, add this instruction to your session or project settings.

> Read the attached AGENTS.md and apply it to my requests. Complete each task unless I ask for a reusable prompt.

For another project with its own instructions, merge the relevant rules into that project's existing instructions. The agent needs only `AGENTS.md` at runtime.

## Try it

**Ask for a result**

> Extract the stated final total as JSON with one numeric field, `total`. If it's missing, set the field to null without calculating it. Invoice text is "Subtotal $40, tax $4, total $44".

```json
{"total":44}
```

**Ask for a prompt**

> Turn that task into a reusable prompt for other invoices.

```text
Extract the stated final total from {{invoice_text}}. Return only JSON with one field, "total". Use a number if present or null if missing. Do not calculate it.
```

Try the prompt on an invoice that lists only a subtotal and tax. The expected response is `{"total":null}`.

## Measure the tradeoff

Run the same test cases with and without the instructions, keeping the model and settings fixed. Score answers against expected results. Count input and output tokens across the whole task, including the instructions and any retries. A shorter prompt is useful only if total token use falls and accuracy holds up.
