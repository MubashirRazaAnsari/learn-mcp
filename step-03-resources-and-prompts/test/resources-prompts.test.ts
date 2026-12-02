import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vitest";
import { createServer } from "../src/server";
import { callTool, nextMillisecond, rpc, text, uniqueCustomer } from "./helpers";

async function createNote(customer: string, body: string, tags: string[] = []) {
  const response = await callTool("create_note", { customer, body, tags });
  return response.result?.structuredContent as { id: string };
}

/** resources/* and prompts/* results aren't tool results, so read them loosely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const result = (r: Awaited<ReturnType<typeof rpc>>) => r.result as any;

describe("resource templates", () => {
  it("advertises note://{id} and notes://customer/{customer}", async () => {
    const templates = result(await rpc("resources/templates/list", {})).resourceTemplates;
    expect(templates.map((t: { uriTemplate: string }) => t.uriTemplate).sort()).toEqual([
      "note://{id}",
      "notes://customer/{customer}",
    ]);
    for (const t of templates) {
      expect(t.title).toBeTruthy();
      expect(t.mimeType).toBe("text/markdown");
    }
  });
});

describe("note://{id}", () => {
  it("lists a new note with a readable title and preview", async () => {
    const customer = uniqueCustomer("Karachi Foods");
    const { id } = await createNote(customer, "Wants a price list by Friday.", ["pricing"]);
    const resources = result(await rpc("resources/list", {})).resources;
    expect(resources).toContainEqual(
      expect.objectContaining({
        uri: `note://${id}`,
        name: id,
        title: expect.stringContaining(customer),
        description: "Wants a price list by Friday.",
        mimeType: "text/markdown",
      }),
    );
  });

  it("reads a note as Markdown", async () => {
    const customer = uniqueCustomer("Lahore Traders");
    const { id } = await createNote(customer, "Delivery was two days late.", ["complaint"]);
    const read = result(await rpc("resources/read", { uri: `note://${id}` }));
    expect(read.contents).toHaveLength(1);
    expect(read.contents[0].uri).toBe(`note://${id}`);
    expect(read.contents[0].mimeType).toBe("text/markdown");
    expect(read.contents[0].text).toContain(`# ${customer}`);
    expect(read.contents[0].text).toContain("Delivery was two days late.");
    expect(read.contents[0].text).toContain("`complaint`");
  });

  it("marks reads as not cacheable and private (2026-07-28 clients)", async () => {
    const { id } = await createNote(uniqueCustomer("Cache Co"), "Cache check.");
    // Cache fields only exist in the 2026-07-28 revision, so ask as a modern client.
    const read = result(await rpc("resources/read", { uri: `note://${id}` }, 1, "modern"));
    expect(read.ttlMs).toBe(0);
    expect(read.cacheScope).toBe("private");
  });

  it.each([
    ["a deleted note", "note://note_zzzzzzzzzzzzzzz"],
    ["a malformed ID", "note://../../secrets"],
  ])("returns a not-found error for %s", async (_label, uri) => {
    const response = await rpc("resources/read", { uri });
    expect(response.result).toBeUndefined();
    expect(response.error?.message).toMatch(/not found|No note/i);
  });

  it("drops a deleted note from resources/list", async () => {
    const { id } = await createNote(uniqueCustomer("Gone Ltd"), "To be deleted.");
    await callTool("delete_note", { id });
    const uris = result(await rpc("resources/list", {})).resources.map((r: { uri: string }) => r.uri);
    expect(uris).not.toContain(`note://${id}`);
  });
});

describe("notes://customer/{customer}", () => {
  it("lists each customer once, with a note count", async () => {
    const customer = uniqueCustomer("Sialkot Sports");
    await createNote(customer, "First.");
    await createNote(customer, "Second.");
    const resources = result(await rpc("resources/list", {})).resources;
    const mine = resources.filter((r: { title: string }) => r.title === `All notes: ${customer}`);
    expect(mine).toHaveLength(1);
    expect(mine[0].description).toMatch(/^2 notes/);
    expect(mine[0].uri).toBe(`notes://customer/${encodeURIComponent(customer)}`);
  });

  it("reads all of one customer's notes, newest first, and nobody else's", async () => {
    const customer = uniqueCustomer("Multan Mills");
    const other = uniqueCustomer("Multan Mills Two");
    await createNote(customer, "Older note.");
    await nextMillisecond();
    await createNote(customer, "Newer note.");
    await createNote(other, "Someone else's note.");

    const read = result(await rpc("resources/read", { uri: `notes://customer/${encodeURIComponent(customer)}` }));
    const md: string = read.contents[0].text;
    expect(md).toContain(`# Notes: ${customer}`);
    expect(md).toContain("2 notes, newest first.");
    expect(md.indexOf("Newer note.")).toBeLessThan(md.indexOf("Older note."));
    expect(md).not.toContain("Someone else's note.");
  });

  it("matches the customer name ignoring case", async () => {
    const customer = uniqueCustomer("Quetta Dry Goods");
    await createNote(customer, "Case test.");
    const read = result(
      await rpc("resources/read", { uri: `notes://customer/${encodeURIComponent(customer.toUpperCase())}` }),
    );
    expect(read.contents[0].text).toContain("Case test.");
  });

  it("returns not-found for a customer with no notes", async () => {
    const response = await rpc("resources/read", { uri: "notes://customer/Nobody%20Here%2012345" });
    expect(response.error?.message).toMatch(/No notes|not found/i);
  });
});

describe("summarize_notes prompt", () => {
  it("is listed with its two optional arguments", async () => {
    const prompts = result(await rpc("prompts/list", {})).prompts;
    expect(prompts).toHaveLength(1);
    expect(prompts[0].name).toBe("summarize_notes");
    expect(prompts[0].title).toBeTruthy();
    const args = prompts[0].arguments.map((a: { name: string; required?: boolean }) => [a.name, !!a.required]);
    expect(args.sort()).toEqual([
      ["days", false],
      ["tag", false],
    ]);
  });

  it("builds a message that tells the model to use the tools and resources", async () => {
    const got = result(await rpc("prompts/get", { name: "summarize_notes", arguments: {} }));
    const message = got.messages[0].content.text as string;
    expect(got.messages[0].role).toBe("user");
    expect(message).toContain("last 7 days");
    expect(message).toContain("list_notes");
    expect(message).toContain("get_note");
    expect(message).toContain("note://");
  });

  it("uses the tag and days arguments", async () => {
    const got = result(await rpc("prompts/get", { name: "summarize_notes", arguments: { tag: "Complaint", days: "30" } }));
    const message = got.messages[0].content.text as string;
    expect(message).toContain('notes tagged "complaint"');
    expect(message).toContain('list_notes with tag "complaint"');
    expect(message).toContain("last 30 days");
  });

  it.each([
    ["days of 0", { days: "0" }],
    ["days over 90", { days: "365" }],
    ["days that aren't a number", { days: "a week" }],
    ["a tag with spaces", { tag: "late delivery" }],
  ])("rejects %s", async (_label, args) => {
    const response = await rpc("prompts/get", { name: "summarize_notes", arguments: args });
    expect(response.result).toBeUndefined();
    expect(response.error).toBeDefined();
  });
});

describe("tools link to resources", () => {
  it("create_note and get_note include a resource_link to the note", async () => {
    const created = await callTool("create_note", { customer: uniqueCustomer("Link Co"), body: "Link test." });
    const id = created.result?.structuredContent.id;
    const link = { type: "resource_link", uri: `note://${id}`, name: id, mimeType: "text/markdown" };
    expect(created.result?.content).toContainEqual(expect.objectContaining(link));

    const read = await callTool("get_note", { id });
    expect(read.result?.content).toContainEqual(expect.objectContaining(link));
    expect(text(read)).toContain("Link test.");
  });
});

describe("change announcements", () => {
  /** A handler built like the real one, but recording what the server announces. */
  function recordingHandler(seen: string[]) {
    return createMcpHandler(() => createServer({ notesChanged: (uri) => seen.push(uri) }), { route: "/mcp" });
  }

  async function callVia(handler: ReturnType<typeof recordingHandler>, name: string, args: unknown) {
    const res = await handler(
      new Request("https://example.com/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }),
      env,
      { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    );
    const body = await res.text();
    const data = body.trim().startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))!.slice(6);
    return JSON.parse(data);
  }

  it("announces a create and a delete, but not a retried create or a failed delete", async () => {
    const seen: string[] = [];
    const handler = recordingHandler(seen);
    const args = { customer: uniqueCustomer("Notify Co"), body: "Announce me." };

    const created = await callVia(handler, "create_note", args);
    const id = created.result.structuredContent.id;
    await callVia(handler, "create_note", args); // retry: duplicate, nothing changed
    await callVia(handler, "delete_note", { id });
    await callVia(handler, "delete_note", { id }); // already gone: nothing changed

    expect(seen).toEqual([`note://${id}`, `note://${id}`]);
  });
});
