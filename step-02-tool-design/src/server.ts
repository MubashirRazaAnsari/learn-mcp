import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { NotesStore } from "./notes-store";
import { registerNotesTools } from "./tools/notes";

export const SERVER_NAME = "learn-mcp-step-02";
export const SERVER_VERSION = "2.0.0";

/**
 * Builds a brand-new MCP server for ONE request.
 *
 * Why a factory: a Worker isolate handles many requests at once. A server
 * shared at module level could carry one request's data into another. Notes
 * themselves live in KV (env.NOTES), never in memory, because memory is
 * per-isolate and short-lived: another isolate, or the same one after a
 * restart, would not see them.
 */
export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Stockroom account notes for sales reps. Use list_notes to browse or filter notes by customer or tag, " +
        "get_note to read one in full, create_note to save a new note, and delete_note only when the user " +
        "asks to delete a specific note.",
    },
  );

  registerNotesTools(server, new NotesStore(env.NOTES));
  return server;
}
