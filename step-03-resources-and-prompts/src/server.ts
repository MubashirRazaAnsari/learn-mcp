import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { NotesStore } from "./notes-store";
import { registerSummarizePrompt } from "./prompts/summarize";
import { registerNoteResources } from "./resources/notes";
import { registerNotesTools } from "./tools/notes";

export const SERVER_NAME = "learn-mcp-step-03";
export const SERVER_VERSION = "3.0.0";

/** How a server announces changes. Passed in, so this file never holds the handler. */
export interface NotesEvents {
  /** Called after a note is created or deleted, with that note's resource URI. */
  notesChanged(uri: string): void;
}

/**
 * Builds a brand-new MCP server for ONE request. Notes live in KV (env.NOTES),
 * never in memory. The same notes are reachable three ways:
 *   - tools      (the model decides to call them)
 *   - resources  (the app or the user decides to attach them)
 *   - a prompt   (the user picks it from a menu to start a task)
 */
export function createServer(events: NotesEvents = { notesChanged() {} }): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Stockroom account notes for sales reps. Use list_notes to browse or filter notes by customer or tag, " +
        "get_note to read one in full, create_note to save a new note, and delete_note only when the user " +
        "asks to delete a specific note. Notes are also published as resources: note://{id} for one note and " +
        "notes://customer/{customer} for all of one customer's notes.",
    },
  );

  const store = new NotesStore(env.NOTES);
  registerNotesTools(server, store, events);
  registerNoteResources(server, store);
  registerSummarizePrompt(server);
  return server;
}
