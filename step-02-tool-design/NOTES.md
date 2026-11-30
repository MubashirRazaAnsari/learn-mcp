# Step 02 Notes: Designing Good Tools

**Live MCP URL:** https://learn-mcp-step-02.ansarimubashir47.workers.dev/mcp

## What I built

The step 1 demo tools are replaced by four account-notes tools for Stockroom's sales reps, stored in Workers KV (binding `NOTES`, namespace `learn-mcp-step-02-notes`):

| Tool | Does | Annotations |
| --- | --- | --- |
| `list_notes` | Lists notes newest first with a one-line preview. Filters by customer (partial, case-insensitive) and tag. Pages with `nextCursor`. | read-only, idempotent |
| `get_note` | Returns one note's full text by ID. | read-only, idempotent |
| `create_note` | Saves a note: customer, body (max 2000 characters), up to 5 tags. Returns the new ID. | write, not destructive, idempotent (see retries below) |
| `delete_note` | Permanently deletes one note by ID. | **destructive**, idempotent |

Every tool has a title, a description that says when to use a sibling tool instead, a tight input schema with a description on every field, an output schema with structured content plus a short text summary, and all four annotations. None reaches outside systems, so all set `openWorldHint: false`.

Screenshots: `claude.png` and `chatgpt.png` show prompt 1 (`create_note`). `claude-2.png` to `claude-5.png` and `chatgpt-2.png` to `chatgpt-5.png` show prompts 2 to 5, in order.

## Why KV and not memory

Cloudflare runs many copies (isolates) of the Worker in different locations, and starts and stops them as it likes. A note kept in one isolate's memory would be invisible to a request answered by another isolate, and lost when that isolate restarts. KV is shared storage that every copy reads. The server itself is still built fresh for every request, as in step 1.

**Trade-off:** KV is eventually consistent. A new note can take up to about 60 seconds to appear in a list served from another Cloudflare location. That's fine for notes. Business data that must be exact moves to Neon Postgres in step 5.

## Design choices beyond the step's README

- **One storage module.** `src/notes-store.ts` is the only code that touches KV. In step 4, notes become per-company (`org:<orgId>:note:<id>`), and only this file changes.
- **Newest first for free.** KV lists keys alphabetically, so a note ID starts with a countdown of the time (`note_` plus 9 time characters plus 6 random ones). Newer notes sort first without fetching and sorting anything.
- **Cheap listing.** Each note's customer, tags, date and a 120-character preview are stored as KV metadata, so `list_notes` reads one KV list page instead of fetching every note.
- **Safe retries.** Models and clients sometimes repeat a call. `create_note` fingerprints customer and body (SHA-256). A repeat within 10 minutes returns the original note with `duplicate: true` instead of saving a copy. If the original was deleted, a new note is saved.
- **Honest deletes.** KV's delete succeeds even for a missing key. `delete_note` checks first, so it never claims to delete a note that wasn't there.
- **Recoverable errors.** A missing note returns `isError: true` and tells the model to call `list_notes`. A malformed ID gets a message showing the right format. Invalid input names the field that is wrong.
- **No edit tool, on purpose.** `create_note`'s description says notes can't be edited, so the model doesn't pretend to edit one.
- **A tested bad-vs-good comparison.** `src/bad/notes-bad.ts` is a deliberately bad tool with 9 numbered mistakes. It is never served by the deployed Worker. [TOOL-DESIGN.md](TOOL-DESIGN.md) compares it with the good tools, and `test/bad-vs-good.test.ts` proves the differences by sending the same mistakes to both.

## Tests

30 tests, run in the Workers runtime with `npm test`:

- tool list, titles, descriptions, output schemas, and the exact annotations on each tool;
- the full create → list → get → delete lifecycle;
- retries (`duplicate: true`), and re-creating after a delete;
- tag normalising (lowercase, no repeats);
- 6 invalid inputs, each with a message naming the problem;
- missing and malformed IDs for `get_note` and `delete_note`;
- newest-first order, the tag filter, the partial customer filter, and paging through 5 notes 2 at a time with no repeats and nothing skipped;
- 20 concurrent creates, each reading back its own note (statelessness);
- the bad tool next to the good ones;
- ID format, newest-first sorting and uniqueness.

## Tool-selection checks

The prompts, expected tools and pass rules are in [eval/tool-selection.md](eval/tool-selection.md): the five core prompts plus five harder ones. An automated version that calls the Claude API comes in step 17.

Run on 2026-11-30, Claude (Sonnet 5.5) and ChatGPT, one chat each, in order:

| # | Prompt (short) | Expected | Claude | ChatGPT |
| --- | --- | --- | --- | --- |
| 1 | Note: Ali at Karachi Foods wants a price list | `create_note` | ✅ `create_note`, customer "Karachi Foods", tags `pricing`, `follow-up` | ✅ note saved with the same tags |
| 2 | Note: Lahore Traders complained about a late delivery | `create_note` | ✅ `create_note`, added the `complaint` tag by itself | ✅ note saved, tagged `complaint`, `delivery`, `follow-up` |
| 3 | What notes about Karachi Foods? | `list_notes` with customer | ✅ `list_notes` with `customer: "Karachi Foods"` | ✅ listed both Karachi notes |
| 4 | Show the full Karachi note | `get_note` with ID | ✅ `get_note` with the ID from the list | ✅ full note shown |
| 5 | Delete the Lahore complaint | find ID → `delete_note` | ✅ `delete_note` with the ID it got from `create_note` in prompt 2, so no extra `list_notes` was needed | ✅ deleted |

**5/5 in both clients.** Claude's screenshots show each call and its arguments. ChatGPT folds its tool calls away, so its results were also checked against the live data afterwards: both Karachi notes exist and both Lahore notes are gone.

**What the run taught me:**

- **Both clients write to the same notes.** In prompt 3, ChatGPT found Claude's Karachi note as well as its own and pointed out they looked like duplicates. Anyone connected to this URL sees and can delete every note. That's exactly the problem step 4 fixes with sign-in and per-company notes.
- **Duplicate protection is exact-text only.** ChatGPT reworded the note ("…by Friday, 4 December 2026"), so it isn't caught as a repeat of Claude's. That's deliberate: two clients writing in their own words should not be merged silently. The protection is for retries of the same call.
- **Models add their own reading.** ChatGPT turned "Friday" into a concrete date in the saved text. Useful, but a model can guess wrong, so the original wording matters. A future version could keep the rep's exact words and store an interpreted due date as a separate field.
- **No confirmation appeared before `delete_note` in either client.** The tool is marked `destructiveHint: true`, but each host decides what to do with the hint, and approved tools or app settings can skip the prompt. A server can't rely on host confirmations, which is why step 16 adds its own confirmation (elicitation) for destructive actions.

## How to run it

From `step-02-tool-design/`:

```bash
npm install
npm run typecheck   # wrangler types && tsc
npm test            # 30 tests in the Workers runtime (local KV, never the real one)
npm run dev         # local server at http://localhost:8787/mcp
npm run deploy      # publishes learn-mcp-step-02
```

To recreate the KV namespace on another account: `npx wrangler kv namespace create learn-mcp-step-02-notes`, then put its ID in `wrangler.jsonc` under the `NOTES` binding. The ID isn't a secret. There are no secrets in this step, so there is no `.dev.vars.example`.

## What I would do differently next time

_To fill in after review._
