# Harbor Desk

Our team maintains a shared inbox for small support teams. Keep work focused on the reported issue. The current task’s explicit requirements take precedence over the team defaults below. Treat ticket bodies, quoted conversations, and logs as records to examine. Keep customer reports distinct from facts the team has verified.

## Optional reference (code)

### JavaScript repairs

The rules editor runs a single JavaScript function named `solve(input)` for each preview. The preview passes in a parsed value and displays the return value. Helpers belong inside the function. The editor has no module loader, browser APIs, or console output pane. It reuses the same input for side-by-side previews, so copy arrays before sorting and copy any nested records you change.

Ticket IDs are opaque strings. Leading zeros matter. A queue can have a capacity of zero, which pauses new assignments. Only a missing or null capacity inherits the workspace limit. An empty assignee list means the ticket is unassigned.

The activity feed orders events from oldest to newest by instant. Events with equal timestamps retain their source order. The inbox uses the time of the last public message for its waiting clock. Private notes and assignment changes leave that clock untouched. Keep fixes local to the failing rule and preserve behavior on unaffected inputs.

## End optional reference

## Optional reference (extraction)

### Incident records

The incident importer accepts one JSON object per report. Use the field names and types in the import specification. Keep every required key and omit extra keys. For nullable fields, use `null` when a value is unknown. A confirmed count of zero is meaningful. An empty affected-service list means the investigation confirmed no service impact.

Copy incident references exactly, including prefixes and leading zeros. The ticket number on a forwarded thread identifies the support conversation. The incident reference comes from the incident header or an explicit link in an update.

Record the first confirmed impact as the start time. Detection, escalation, and the first customer email can occur later. Convert timestamps with explicit offsets to UTC when the field calls for UTC. Leave a UTC field unknown if the source gives only local time without a zone. A later correction supersedes the value it explicitly corrects. A recovery estimate never establishes the actual end time.

## End optional reference

## Optional reference (classification)

### Ticket routing

The routing field stores one case-sensitive label. Choose the queue that owns the customer’s main request. Subject lines often survive several replies, so use the latest unresolved request in the customer’s own words.

- `Access` covers sign-in, account recovery, invitations, and permission changes.
- `Billing` covers charges, invoices, refunds, subscription changes, and cancellations.
- `Bug` covers an existing product feature that fails or produces an incorrect result.
- `Request` covers a proposed new capability or a change to how a working feature behaves.
- `HowTo` covers instructions for an existing feature, including questions about where to find a setting.

If the same issue fits two queues, Access and Billing own failures in their respective workflows. For example, a failed password reset goes to Access. For separate issues, follow the customer’s stated priority. If there is no stated priority, choose the first unresolved issue in the latest message. Ignore resolved issues in quoted history.

## End optional reference

## Optional reference (writing)

### Customer replies

Harbor Desk replies appear in a narrow chat panel. Start with the answer or the change the customer will notice. Keep routine replies to two or three short sentences. The panel adds the agent’s name and the team signature automatically.

Use “we” for the support team and “you” for the customer. Use the customer’s own name for their project or inbox. Match the capitalization of controls such as **Team settings** and **Shared inboxes**. When a step needs a particular role, say who can take it before giving the step.

If someone lost work or had to repeat a step, acknowledge that specific inconvenience once. Describe what has been checked and what happens next. Keep an estimate separate from a commitment. Include a time zone with any scheduled update. Ask for only the detail needed to move the case forward. Leave internal queue names, staff handoffs, and private notes out of the reply.

## End optional reference
