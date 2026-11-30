import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { registerBadNotesTool } from "../src/bad/notes-bad";
import { NotesStore } from "../src/notes-store";
import { callTool, text } from "./helpers";

/**
 * Evidence for TOOL-DESIGN.md: the same mistakes sent to the bad tool and to
 * the good tools. The bad tool is served only here, never by the real Worker.
 */
const badHandler = createMcpHandler(
  () => {
    const server = new McpServer({ name: "bad-notes", version: "0.0.0" });
    registerBadNotesTool(server, new NotesStore(env.NOTES));
    return server;
  },
  { route: "/mcp" },
);

async function callBad(args: Record<string, unknown>) {
  const res = await badHandler(
    new Request("https://example.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "notes", arguments: args } }),
    }),
    env,
    { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
  );
  const body = await res.text();
  const data = body.trim().startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))!.slice(6);
  return JSON.parse(data) as { result?: { isError?: boolean; content?: Array<{ text: string }> } };
}

describe("bad tool vs good tools", () => {
  it("bad: saves an empty note and says only 'ok'; good: refuses and names the field", async () => {
    const bad = await callBad({ action: "add", data: { customer: "", text: "" } });
    expect(bad.result?.isError).toBeFalsy();
    expect(bad.result?.content?.[0]?.text).toBe("ok");

    const good = await callTool("create_note", { customer: "", body: "" });
    expect(good.result?.isError).toBe(true);
    expect(text(good)).toMatch(/customer|body/);
  });

  it("bad: 'deletes' a note that never existed; good: says so and suggests list_notes", async () => {
    const bad = await callBad({ action: "remove", data: "note_zzzzzzzzzzzzzzz" });
    expect(bad.result?.content?.[0]?.text).toBe("ok");

    const good = await callTool("delete_note", { id: "note_zzzzzzzzzzzzzzz" });
    expect(good.result?.isError).toBe(true);
    expect(text(good)).toContain("list_notes");
  });

  it("bad: an action the model guessed wrong gives a bare 'error'", async () => {
    const bad = await callBad({ action: "create", data: { text: "hello" } });
    expect(bad.result?.content?.[0]?.text).toBe("error");
  });
});
