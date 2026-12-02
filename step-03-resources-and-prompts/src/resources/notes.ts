import { ResourceNotFoundError, ResourceTemplate, type McpServer } from "@modelcontextprotocol/server";
import { NOTE_ID_PATTERN, NotesStore, customerNotesUri, noteUri } from "../notes-store";
import { noteAsMarkdown } from "../tools/notes";

/**
 * Notes change, and from step 4 they belong to one user's company. So clients
 * must not reuse a read for later (ttl 0), and a cache must never share one
 * caller's result with another (private).
 */
const NO_SHARED_CACHE = { ttlMs: 0, cacheScope: "private" } as const;

/** How many items resources/list returns per template. Larger sets: use the list_notes tool. */
const LIST_LIMIT = 100;

/**
 * Resources are chosen by the app or the user (for example "attach this note"),
 * not by the model. They are read-only: every change goes through a tool.
 */
export function registerNoteResources(server: McpServer, store: NotesStore): void {
  // ------------------------------------------------------------ note://{id}
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const { notes } = await store.list({ limit: LIST_LIMIT });
        return {
          resources: notes.map((n) => ({
            uri: noteUri(n.id),
            name: n.id,
            title: `${n.customer} · ${n.createdAt.slice(0, 10)}`,
            description: n.preview,
            mimeType: "text/markdown",
          })),
        };
      },
    }),
    {
      title: "Account note",
      description: `One sales rep's account note, as Markdown. Lists the newest ${LIST_LIMIT} notes.`,
      mimeType: "text/markdown",
      cacheHint: NO_SHARED_CACHE,
    },
    async (uri, { id }) => {
      // Template variables arrive as strings (or arrays for list-style templates).
      const noteId = String(id);
      // Same rule as the tools: a malformed ID is "not found", never a KV lookup.
      const note = NOTE_ID_PATTERN.test(noteId) ? await store.get(noteId) : null;
      if (!note) throw new ResourceNotFoundError(uri.href, `No note at ${uri.href}. It may have been deleted.`);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: noteAsMarkdown(note) }] };
    },
  );

  // ------------------------------------------------- notes://customer/{customer}
  // Stockroom's ask is "attach an ACCOUNT's notes", so one resource bundles a customer's notes.
  server.registerResource(
    "customer-notes",
    new ResourceTemplate("notes://customer/{customer}", {
      list: async () => {
        const customers = await store.customers();
        return {
          resources: customers.slice(0, LIST_LIMIT).map((c) => ({
            uri: customerNotesUri(c.customer),
            name: `notes-${c.customer}`,
            title: `All notes: ${c.customer}`,
            description: `${c.count} note${c.count === 1 ? "" : "s"}, latest ${c.latest.slice(0, 10)}`,
            mimeType: "text/markdown",
          })),
        };
      },
    }),
    {
      title: "All notes for one customer",
      description: "Every recent note about one customer (newest 20), as one Markdown document.",
      mimeType: "text/markdown",
      cacheHint: NO_SHARED_CACHE,
    },
    async (uri, { customer }) => {
      const name = decodeURIComponent(String(customer)).trim();
      const notes = name ? await store.forCustomer(name) : [];
      if (notes.length === 0) {
        throw new ResourceNotFoundError(uri.href, `No notes for customer "${name}".`);
      }
      const header = `# Notes: ${notes[0]!.customer}\n\n${notes.length} note${notes.length === 1 ? "" : "s"}, newest first.\n`;
      const body = notes.map((n) => noteAsMarkdown(n).replace(/^# .*\n/, `## ${n.createdAt.slice(0, 10)} · ${n.id}\n`));
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: [header, ...body].join("\n") }] };
    },
  );
}
