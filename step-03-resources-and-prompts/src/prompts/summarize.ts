import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * A prompt is a message template the USER picks (often from a slash menu).
 * It does no work itself: it builds the opening message, and the model then
 * uses the notes tools and resources to do the task.
 *
 * Prompt arguments always arrive as strings, so numbers are validated as text.
 */
export function registerSummarizePrompt(server: McpServer): void {
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize my notes",
      description: "Summarize recent account notes, optionally only those with one tag, as a short manager's briefing.",
      argsSchema: z.object({
        tag: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9][a-z0-9-]{0,29}$/, "a tag is 1 to 30 lowercase letters, digits or hyphens")
          .optional()
          .describe('Only notes with this tag, for example "complaint". Leave empty for all notes.'),
        days: z
          .string()
          .trim()
          .regex(/^([1-9]|[1-8][0-9]|90)$/, "days must be a whole number from 1 to 90")
          .optional()
          .describe("How many days back to look. Defaults to 7."),
      }),
    },
    ({ tag, days }) => {
      const period = Number(days ?? "7");
      const scope = tag ? `notes tagged "${tag}"` : "all notes";
      const filter = tag ? ` with tag "${tag}"` : "";

      const text = [
        `Summarize ${scope} from the last ${period} day${period === 1 ? "" : "s"} as a short briefing for a sales manager.`,
        "",
        "How to get the notes:",
        `1. Call list_notes${filter}, newest first. Keep following nextCursor while notes are still inside the period, then stop.`,
        "2. Ignore notes created before the period (each note shows its date).",
        "3. For any note whose preview is cut off (ends with …), call get_note with its ID to read the full text.",
        "   If the app has attached notes as resources (note://… or notes://customer/…), use those instead of fetching again.",
        "",
        "Write the briefing as:",
        "- **Headline:** one sentence on the most important thing.",
        "- **By customer:** one bullet per customer with what happened and any next step or deadline.",
        "- **Needs attention:** complaints, overdue promises or risks, if any.",
        "Mention note IDs in brackets so the manager can open them. Don't invent anything the notes don't say.",
        "If there are no notes in the period, say so in one sentence.",
      ].join("\n");

      return {
        description: `Briefing on ${scope}, last ${period} days`,
        messages: [{ role: "user", content: { type: "text", text } }],
      };
    },
  );
}
