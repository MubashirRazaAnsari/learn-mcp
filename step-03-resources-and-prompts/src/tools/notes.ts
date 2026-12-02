import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NOTE_ID_PATTERN, NotesStore, noteUri, type Note, type NoteSummary } from "../notes-store";
import type { NotesEvents } from "../server";

// ---------------------------------------------------------------------------
// Shared schemas. Every field has a description, because the model reads them.
// ---------------------------------------------------------------------------

const noteId = z
  .string()
  .trim()
  .regex(NOTE_ID_PATTERN, "id must look like note_ followed by 15 lowercase letters or digits")
  .describe('A note ID returned by list_notes or create_note, for example "note_0yq3k2m9a7f2b1c".');

const customer = z
  .string()
  .trim()
  .min(1, "customer must not be empty")
  .max(80, "customer must be 80 characters or fewer")
  .describe('The customer company the note is about, for example "Karachi Foods".');

const tag = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,29}$/, "tags are 1 to 30 lowercase letters, digits or hyphens")
  .describe('A short label such as "pricing", "follow-up" or "complaint".');

const noteSchema = z.object({
  id: z.string(),
  customer: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string().describe("ISO 8601 UTC timestamp."),
});

const summarySchema = z.object({
  id: z.string(),
  customer: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  preview: z.string().describe("The first 120 characters of the note, on one line."),
});

// None of these tools reaches anything outside Stockroom's own store.
const CLOSED_WORLD = { openWorldHint: false } as const;

/** Registers the four notes tools on a per-request server. */
export function registerNotesTools(server: McpServer, store: NotesStore, events: NotesEvents): void {
  // ------------------------------------------------------------------ list_notes
  server.registerTool(
    "list_notes",
    {
      title: "List account notes",
      description:
        "List sales reps' account notes, newest first, with a short preview of each. " +
        "Use to browse notes or find notes about a customer or with a tag. " +
        "Returns IDs only with previews: to read a note's full text, call get_note with its ID. " +
        "When nextCursor is present, more notes exist: call again with that cursor.",
      inputSchema: z.object({
        customer: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .optional()
          .describe("Only notes whose customer name contains this text (case-insensitive), for example \"karachi\"."),
        tag: tag.optional().describe("Only notes with this exact tag."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("How many notes to scan in this page, 1 to 50. Defaults to 20."),
        cursor: z
          .string()
          .min(1)
          .max(1024)
          .optional()
          .describe("The nextCursor from a previous list_notes call, to get the next page. Leave out for the first page."),
      }),
      outputSchema: z.object({
        notes: z.array(summarySchema),
        nextCursor: z.string().optional().describe("Present when more notes exist."),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, ...CLOSED_WORLD },
    },
    async ({ customer: customerFilter, tag: tagFilter, limit, cursor }) => {
      const result = await store.list({ customer: customerFilter, tag: tagFilter, limit, cursor });
      const lines = result.notes.map(formatSummary);
      const header =
        result.notes.length === 0
          ? "No notes found on this page."
          : `${result.notes.length} note${result.notes.length === 1 ? "" : "s"}, newest first:`;
      const more = result.nextCursor
        ? `\nMore notes may match: call list_notes again with cursor "${result.nextCursor}".`
        : "";
      return {
        content: [{ type: "text", text: [header, ...lines].join("\n") + more }],
        structuredContent: result,
      };
    },
  );

  // ------------------------------------------------------------------ get_note
  server.registerTool(
    "get_note",
    {
      title: "Read one account note",
      description:
        "Read the full text of one account note by its ID. " +
        "If you don't have the ID, call list_notes first (it can filter by customer or tag).",
      inputSchema: z.object({ id: noteId }),
      outputSchema: noteSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, ...CLOSED_WORLD },
    },
    async ({ id }) => {
      const note = await store.get(id);
      if (!note) return notFound(id);
      return {
        content: [{ type: "text", text: formatNote(note) }, noteLink(note)],
        structuredContent: note,
      };
    },
  );

  // ------------------------------------------------------------------ create_note
  server.registerTool(
    "create_note",
    {
      title: "Save an account note",
      description:
        "Save a new account note about a customer, for example after a call or visit. " +
        "Returns the new note's ID. Saving the same customer and text again within 10 minutes " +
        "returns the original note instead of a duplicate. Notes can't be edited: to change one, " +
        "create a new note (and delete the old one only if the user asks).",
      inputSchema: z.object({
        customer,
        body: z
          .string()
          .trim()
          .min(1, "body must not be empty")
          .max(2000, "body must be 2000 characters or fewer")
          .describe('What happened and what to do next, for example "Called Ali, wants a price list by Friday."'),
        tags: z
          .array(tag)
          .max(5, "use at most 5 tags")
          .default([])
          .describe("Up to 5 short labels. Leave out if none fit."),
      }),
      outputSchema: noteSchema.extend({
        duplicate: z.boolean().describe("True when an identical recent note was returned instead of saving a copy."),
      }),
      // Not read-only, but not destructive either: it only adds.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, ...CLOSED_WORLD },
    },
    async ({ customer: name, body, tags }) => {
      const { note, duplicate } = await store.create({ customer: name, body, tags: [...new Set(tags)] });
      // A retry changes nothing, so there's nothing to announce.
      if (!duplicate) events.notesChanged(noteUri(note.id));
      const text = duplicate
        ? `This note was already saved as ${note.id}, so no copy was made.`
        : `Saved note ${note.id} for ${note.customer}.`;
      return {
        content: [{ type: "text", text }, noteLink(note)],
        structuredContent: { ...note, duplicate },
      };
    },
  );

  // ------------------------------------------------------------------ delete_note
  server.registerTool(
    "delete_note",
    {
      title: "Delete an account note",
      description:
        "Permanently delete one account note by its ID. It can't be recovered. " +
        "Only use when the user clearly asks to delete that note.",
      inputSchema: z.object({ id: noteId }),
      outputSchema: z.object({ id: z.string(), deleted: z.literal(true) }),
      // Destructive, so hosts ask the user to confirm. Idempotent: deleting twice
      // leaves the same end state (the note is gone).
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, ...CLOSED_WORLD },
    },
    async ({ id }) => {
      const deleted = await store.delete(id);
      if (!deleted) return notFound(id);
      events.notesChanged(noteUri(id));
      return {
        content: [{ type: "text", text: `Deleted note ${id}.` }],
        structuredContent: { id, deleted: true as const },
      };
    },
  );
}

// ---------------------------------------------------------------------------
// Formatting and errors
// ---------------------------------------------------------------------------

/** A recoverable error: it says what went wrong and which tool to call next. */
function notFound(id: string) {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: `No note with ID ${id}. It may have been deleted. Call list_notes to see the notes that exist.`,
      },
    ],
  };
}

/**
 * A pointer from a tool result to the note's resource, so a client can show it
 * as an attachable item. The tool text still has everything the model needs.
 */
function noteLink(note: Note) {
  return {
    type: "resource_link" as const,
    uri: noteUri(note.id),
    name: note.id,
    title: `${note.customer} · ${note.createdAt.slice(0, 10)}`,
    mimeType: "text/markdown",
  };
}

function formatSummary(s: NoteSummary): string {
  const tags = s.tags.length ? ` [${s.tags.join(", ")}]` : "";
  return `- ${s.id} · ${s.customer}${tags} · ${s.createdAt.slice(0, 10)}: ${s.preview}`;
}

function formatNote(n: Note): string {
  const tags = n.tags.length ? `\nTags: ${n.tags.join(", ")}` : "";
  return `Note ${n.id} about ${n.customer} (${n.createdAt})${tags}\n\n${n.body}`;
}

/** Shared with the resources, so a note reads the same as a tool result or an attachment. */
export function noteAsMarkdown(n: Note): string {
  const tags = n.tags.length ? n.tags.map((t) => `\`${t}\``).join(" ") : "none";
  return `# ${n.customer}\n\n- **Note:** ${n.id}\n- **Created:** ${n.createdAt}\n- **Tags:** ${tags}\n\n${n.body}\n`;
}
