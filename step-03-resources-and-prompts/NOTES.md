# Step 03 Notes: Resources and Prompts

**Live MCP URL:** https://learn-mcp-step-03.ansarimubashir47.workers.dev/mcp

## What I built

The step 2 notes server, now reachable all three MCP ways. It has its own KV namespace (`learn-mcp-step-03-notes`), so testing here never changes the step 2 data that is still being graded.

| Feature | Kind | Who chooses it |
| --- | --- | --- |
| `list_notes`, `get_note`, `create_note`, `delete_note` | Tools | The **model** decides to call them |
| `note://{id}`: one note as Markdown | Resource template | The **app or user** attaches it |
| `notes://customer/{customer}`: all of one customer's notes as one document | Resource template | The **app or user** attaches it |
| `summarize_notes` (optional `tag` and `days`) | Prompt | The **user** picks it from a menu |

Screenshots:

| File | Shows |
| --- | --- |
| `claude.png` | Claude offering the `summarize_notes` prompt under **+ → Plugins → Stockroom step 03**, after saving three notes |
| `claude-2.png` | Claude saving three notes with `create_note`, with the server's instructions shown in the tool result |
| `claude-3.png` | Claude's client-side "not loaded yet" error, then its tool search finding `create_note` (see below) |
| `chatgpt.png` | ChatGPT saving the same three notes through the tools |
| `chatgpt-2.png` | ChatGPT's **+** menu: the app can be mentioned, but no prompts or resources are listed |
| `inspector-connected.png` | MCP Inspector connected to the live URL: `initialize`, `tools/list`, `prompts/list`, `resources/list` and `resources/templates/list` all OK |
| `inspector-resources.png` | Inspector listing the note and customer-bundle resources, and reading `note://…` as Markdown |
| `inspector-prompt.png` | Inspector showing `summarize_notes` with its optional `tag` and `days` arguments |

Claude and ChatGPT don't offer resources for attaching, so the resource evidence comes from the Inspector, which the step's checklist allows.

## The three primitives, and who controls each

- **Tools are model-controlled.** The model reads their names and descriptions and decides when to call them, with arguments it chooses. Anything with side effects must be a tool.
- **Resources are application-controlled.** They are read-only data at a URI. The host app lists them and the user (or the app) chooses what to attach to the conversation. The model doesn't pick them.
- **Prompts are user-controlled.** A prompt is a named message template, usually shown as a slash command. The user picks it and fills in its arguments. The server returns the opening message, and the model does the work with tools.

## Tool, resource or prompt? Feature by feature

| Feature | Is | Why |
| --- | --- | --- |
| Find notes by customer or tag | Tool (`list_notes`) | The model chooses the filter from the conversation, and the result depends on those arguments. |
| Read one note | **Both** a tool (`get_note`) and a resource (`note://{id}`) | Same data, two different deciders. The model fetches through the tool mid-task. A rep attaches through the resource before asking. Both use one formatter, so a note reads the same either way. |
| Attach an account's notes | Resource (`notes://customer/{customer}`) | This is Stockroom's exact ask: "attach an account's notes". It's a browsable list of customers, and attaching one is the user's choice, not the model's. |
| Save, delete | Tools only | They change data. Resources are read-only by design. |
| Weekly briefing for managers | Prompt (`summarize_notes`) | A ready-made task the user starts on purpose. It fetches nothing itself: its message tells the model how to use the tools and resources. |

**What should move?** Nothing in this step. The briefing's know-how (how to group notes, what counts as "needs attention") is the kind of reusable procedure that step 10 moves into a skill.

## Design choices beyond the README

- **A second resource template for whole accounts.** `notes://customer/{customer}` answers Stockroom's ask directly. It lists each customer once with a note count, and reads the newest 20 notes for that customer only (exact name, ignoring case). A test checks that a similar name ("Multan Mills Two") never leaks into "Multan Mills".
- **Tool results link to resources.** `create_note` and `get_note` add a `resource_link` to `note://{id}`, so a client can show the note as an attachable item. The text content still has everything the model needs, for clients that ignore links.
- **No caching of notes.** Reads say `ttlMs: 0` and `cacheScope: "private"`. Notes change, and from step 4 each note belongs to one company, so a shared cache must never hand one caller's note to another. That needs to be right before sign-in arrives, not after.
- **Not-found is a protocol error for resources.** A missing or malformed URI throws `ResourceNotFoundError`. A tool reports a missing note as a recoverable tool error the model reads (`isError: true`), but a resource read is made by the app, so a protocol error is the right signal. A malformed ID (`note://../../secrets`) is rejected before any KV lookup.
- **Validated prompt arguments.** Prompt arguments are always strings, so `days` is checked as text (a whole number from 1 to 90) and `tag` uses the same format as the tools. Bad values are rejected, not guessed.
- **Change announcements only for real changes.** A retried `create_note` (duplicate) and a delete of a missing note announce nothing (tested).
- **Both protocol revisions are tested.** Every earlier test sent 2025-style requests. This step's helper can also speak the 2026-07-28 revision (a `_meta` envelope plus `Mcp-Method` and `Mcp-Name` headers), and the main flows run both ways. That's how I found that cache hints only appear for 2026-07-28 clients, and that a modern request without a matching `Mcp-Method` header is rejected with a 400.

## List-changed notifications, and their limits

When a note is created or deleted, the server calls the handler's `notify.resourcesChanged()` and `notify.resourceUpdated("note://…")`. These only reach clients that hold an open `subscriptions/listen` stream **on the same handler, in the same Worker isolate**: the handler's default event bus lives in that isolate's memory. A `create_note` handled by another isolate (another location, or after a restart) never reaches a listener connected elsewhere.

That's fine for this step because:

- the notification is only a hint to re-fetch. Missing one costs freshness, not correctness: the next `resources/list` is always right, because it reads KV.
- the notes are still never kept in memory. Only the "something changed" signal is in-process.
- clients today mostly re-list when the user opens the attach menu anyway.

To deliver notifications across isolates, the event bus would need shared state, such as a Durable Object that every isolate publishes to (step 11).

## Why MCP prompts are rarely used today, and how skills (step 10) differ

**Why prompts fell out of use:**

- **Only the user can start one.** The model can't decide to use a prompt halfway through a task, so all the know-how in it is unavailable unless the user remembers to pick it.
- **Clients show them unevenly.** Some show a slash menu, some bury prompts in an attach menu, and some don't show them at all. A feature that's invisible in half the clients isn't worth much.
- **A prompt is just one opening message.** It carries no files, no references and no steps the model can come back to later.

**How a skill served over MCP differs:**

| | MCP prompt | Skill over MCP (step 10) |
| --- | --- | --- |
| Who picks it | The user, from a menu | The model, from the skill's short description, whenever the task matches (the user can still name it) |
| When it loads | Up front, as the first message | Only when needed: the model sees a short description first and loads the full instructions when it decides to use the skill |
| What it holds | One message template | Instructions, plus reference files and scripts it can open later |
| Across clients | Depends on each client's prompt UI | Works wherever the model can read the skill, because no special menu is needed |

So the briefing instructions in `summarize_notes` are a good candidate for a skill in step 10: "how to brief a sales manager from notes" would then be used whenever a manager asks for a summary, not only when someone remembers the slash command.

## Tests

56 tests across 6 files, run in the Workers runtime with `npm test`:

- **Step 2's 30 tests**, still passing (the tools are unchanged apart from resource links and change announcements).
- **Resource templates:** both URIs advertised with titles and the Markdown type; listing, reading and newest-first order; per-customer isolation and ignoring case; missing, deleted and malformed URIs; no cache on reads.
- **The prompt:** listed with two optional arguments; the default message mentions the tools and the resources; `tag` and `days` are used; four invalid arguments are rejected.
- **Resource links** on `create_note` and `get_note`.
- **Change announcements:** sent for a create and a delete, not for a retry or a missing note.
- **Both protocol revisions:** listing, the create → read-as-resource → delete flow, and tool errors, once as a 2025 client and once as a 2026-07-28 client.

**A flaky test, and what it taught me.** One full run failed once and the next 18 passed. The most likely cause is in the two "newest first" tests. Note IDs sort by creation time to the millisecond, and the Workers runtime only moves `Date.now()` forward between I/O. So two notes created back to back can share a millisecond, and then the random part of the ID decides their order. Those tests now wait for the clock to move (`nextMillisecond()` in `test/helpers.ts`) before creating the newer note. In production, two notes saved in the same millisecond really are simultaneous, so either order is correct for them.

## How to run it

From `step-03-resources-and-prompts/`:

```bash
npm install
npm run typecheck
npm test            # 56 tests, local KV
npm run dev         # http://localhost:8787/mcp
npm run inspect     # MCP Inspector: Resources and Prompts tabs
npm run deploy
```

The KV namespace is `learn-mcp-step-03-notes`, created with `npx wrangler kv namespace create learn-mcp-step-03-notes`. Its ID is in `wrangler.jsonc` and isn't a secret. This step has no secrets, so there is no `.dev.vars.example`.

## How each client shows resources and prompts

Tested on 2026-12-02 against the live server, which had 3 notes, so `resources/list` returned 5 resources (3 notes and 2 customer bundles).

| Client | Prompts | Resources |
| --- | --- | --- |
| **Claude** (claude.ai) | ✅ Shown under **+ → Plugins → Stockroom step 03 → "Add from Stockroom step 03" → Summarize my notes** | ❌ Not offered in that menu, even after a reload, a restart and a new chat. The model still reaches the same notes through the tools. |
| **ChatGPT** | ❌ Not shown. The **+** menu offers the whole app ("@ Stockroom step 03"), with no list of prompts | ❌ Not shown. It uses the server through its tools only: "save three notes" called `create_note` three times with the right tags |
| **MCP Inspector** | ✅ Listed, with both optional arguments | ✅ All 5 listed under URIs, both templates under Templates. Reads render as Markdown. |

**What this means.** The server publishes resources and the prompt correctly (the Inspector lists and reads all of them). Claude shows the prompt but not the resources. ChatGPT shows neither and works through tools alone. That matches the step's point that resources are *application*-controlled: whether a user can attach one is the host's decision. Because of this:

- the notes stay reachable through the tools (`get_note`, `list_notes`), so nothing depends on a host's attach menu;
- tool results carry a `resource_link` to `note://{id}`, so a host that does support resources can offer the note from the reply;
- resources still matter for later steps: widgets (`ui://`, step 9) and skills (`skill://`, step 10) are both delivered as resources, and hosts *do* read those.

**A client-side tool-loading error seen in Claude.** In one chat, Claude's first `create_note` call failed with *"has not been loaded yet … call tool_search first"*. That error comes from Claude's app, which loads connector tools only when needed: the call never reached this server. Claude then searched its tools for "create account note", found this server's tool by its title ("Save an account note"), and saved all three notes. Clear titles and descriptions are what make that search work.

## What I would do differently next time

_To fill in after review._
