/**
 * ⚠️ A DELIBERATELY BAD tool, kept only for comparison (see TOOL-DESIGN.md).
 * It is NOT registered on the deployed server. Every numbered comment marks a
 * mistake that the good tools in src/tools/notes.ts avoid.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { NotesStore } from "../notes-store";

export function registerBadNotesTool(server: McpServer, store: NotesStore): void {
  server.registerTool(
    // 1. Vague name: "notes" says nothing about what happens. List? Save? Delete?
    "notes",
    {
      // 2. No title, and a description that doesn't say what it returns or when to use it.
      description: "Notes tool.",
      // 3. One tool for reads AND writes, picked by a free-text "action".
      //    The host can't mark it safe or dangerous, so it can't auto-approve reads
      //    or ask before deletes. (The Anthropic Directory rejects this outright.)
      // 4. Loose schema: any string for action, any value for data, no limits,
      //    no descriptions. The model has to guess the shape.
      inputSchema: z.object({
        action: z.string(),
        data: z.any(), // eslint-disable-line @typescript-eslint/no-explicit-any -- deliberately bad
      }),
      // 5. No annotations and no output schema.
    },
    async ({ action, data }) => {
      if (action === "add") {
        // 6. Saves whatever arrives: empty text, huge text, numbers, objects.
        const { note } = await store.create({
          customer: String(data?.customer ?? ""),
          body: String(data?.text ?? data ?? ""),
          tags: [],
        });
        // 7. "ok" with no ID: the model can't refer to the note it just made.
        void note;
        return { content: [{ type: "text", text: "ok" }] };
      }
      if (action === "remove") {
        await store.delete(String(data));
        // 8. Claims success even when nothing was deleted.
        return { content: [{ type: "text", text: "ok" }] };
      }
      // 9. An unknown action gives a dead end, with no hint about what would work.
      return { content: [{ type: "text", text: "error" }] };
    },
  );
}
