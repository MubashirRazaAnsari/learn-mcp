# Bad Tool vs Good Tools

The deliberately bad tool is in [`src/bad/notes-bad.ts`](src/bad/notes-bad.ts). The good tools are in [`src/tools/notes.ts`](src/tools/notes.ts). The bad tool is never served by the deployed Worker. [`test/bad-vs-good.test.ts`](test/bad-vs-good.test.ts) sends the same mistakes to both, so the differences below are tested, not just claimed.

## Side by side

| | Bad: `notes` | Good: `list_notes`, `get_note`, `create_note`, `delete_note` |
| --- | --- | --- |
| **Name** | `notes`: could mean anything | A verb and a noun: the name says what happens |
| **Description** | "Notes tool." | What it does, what it returns, when to use a sibling tool instead |
| **Reads vs writes** | One tool, with an `action` string choosing read, add or remove | One tool per action, so each gets its own safety hints |
| **Input schema** | `action: string`, `data: any`, no limits, no descriptions | Required fields, length limits, an ID pattern, a tag format, a 1 to 50 limit, a description on every field |
| **Annotations** | None, so hosts must assume the worst | `readOnlyHint` on reads, `destructiveHint` only on `delete_note`, plus `idempotentHint` and `openWorldHint` |
| **Output** | `"ok"` | Structured content matching an `outputSchema`, plus a short text summary with the note's ID |
| **Errors** | `"ok"` even when nothing happened; `"error"` with no hint | `isError: true` with what went wrong and the next tool to call |
| **Retries** | Every retry saves a duplicate | A retry within 10 minutes returns the original note |

## Why the good version gets called correctly more often

1. **The model chooses tools from names and descriptions alone.** It never sees the code. "notes" plus "Notes tool." gives it nothing to match a request like "what did I promise Karachi Foods?" against. `list_notes`, whose description mentions filtering by customer, matches directly.
2. **The model has to guess the bad tool's arguments.** With `action: string` it may send `"add"`, `"create"`, `"save"` or `"new"`. Only `"add"` works, and the reply to the others is a bare `"error"` (tested). The good tools have no hidden vocabulary: the schema *is* the contract.
3. **Sibling hints stop wrong-tool calls.** `get_note` says "if you don't have the ID, call `list_notes` first", and `list_notes` says it returns previews only. So the model doesn't try to read full text from the list, or call `get_note` with a customer name.
4. **Annotations change what the host does.** Claude and ChatGPT can run read-only tools with less friction and ask the user before a destructive one. A single mixed tool can't be marked either way, so the host must treat even a harmless read as risky, or a delete as safe. Neither is acceptable in front of a customer's staff.
5. **Useful replies let the model continue.** After `create_note` the model has the note's ID and can read or delete it later. After `"ok"` it has nothing to refer to. When a note is missing, the good error names `list_notes`, which turns a dead end into a next step.
6. **Validation at the edge protects the data.** The bad tool saved an empty note and reported success (tested). The good tool refuses and names the field, so the model can fix its own call.

## What it costs

The good tools take more tokens in the model's context: four schemas with descriptions instead of one tiny one. With four tools that is a few hundred tokens, a fair price for correct calls. The tool-design guide puts the comfortable limit at about 15 tools before switching to a search-and-execute pattern.
