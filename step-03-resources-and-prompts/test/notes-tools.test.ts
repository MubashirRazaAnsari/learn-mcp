import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callTool, nextMillisecond, rpc, text, uniqueCustomer } from "./helpers";

const MISSING_ID = "note_zzzzzzzzzzzzzzz";

async function createNote(customer: string, body: string, tags: string[] = []) {
  const response = await callTool("create_note", { customer, body, tags });
  expect(response.result?.isError).toBeFalsy();
  return response.result?.structuredContent as { id: string; duplicate: boolean };
}

describe("tools/list", () => {
  it("exposes exactly the four notes tools", async () => {
    const tools = (await rpc("tools/list", {})).result?.tools ?? [];
    expect(tools.map((t) => t.name).sort()).toEqual(["create_note", "delete_note", "get_note", "list_notes"]);
  });

  it("gives every tool a title, a description, an output schema and full annotations", async () => {
    const tools = (await rpc("tools/list", {})).result?.tools ?? [];
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(tool.description?.length, tool.name).toBeGreaterThan(60);
      expect(tool.outputSchema, tool.name).toBeTruthy();
      for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
        expect(typeof tool.annotations?.[hint], `${tool.name}.${hint}`).toBe("boolean");
      }
    }
  });

  it("marks only reads as read-only and only delete_note as destructive", async () => {
    const tools = (await rpc("tools/list", {})).result?.tools ?? [];
    const byName = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    expect(byName.list_notes?.readOnlyHint).toBe(true);
    expect(byName.get_note?.readOnlyHint).toBe(true);
    expect(byName.create_note?.readOnlyHint).toBe(false);
    expect(byName.delete_note?.readOnlyHint).toBe(false);
    expect(byName.delete_note?.destructiveHint).toBe(true);
    expect(byName.create_note?.destructiveHint).toBe(false);
  });
});

describe("full lifecycle", () => {
  it("creates, lists, reads and deletes a note", async () => {
    const customer = uniqueCustomer("Karachi Foods");
    const created = await createNote(customer, "Called Ali, wants a price list by Friday.", ["pricing", "follow-up"]);
    expect(created.id).toMatch(/^note_[0-9a-z]{15}$/);
    expect(created.duplicate).toBe(false);

    const listed = await callTool("list_notes", { customer });
    expect(listed.result?.structuredContent.notes).toEqual([
      expect.objectContaining({
        id: created.id,
        customer,
        tags: ["pricing", "follow-up"],
        preview: "Called Ali, wants a price list by Friday.",
      }),
    ]);

    const read = await callTool("get_note", { id: created.id });
    expect(read.result?.structuredContent.body).toBe("Called Ali, wants a price list by Friday.");
    expect(text(read)).toContain(customer);

    const deleted = await callTool("delete_note", { id: created.id });
    expect(deleted.result?.structuredContent).toEqual({ id: created.id, deleted: true });

    const gone = await callTool("get_note", { id: created.id });
    expect(gone.result?.isError).toBe(true);
  });
});

describe("create_note", () => {
  it("returns the original note when the same call is retried", async () => {
    const customer = uniqueCustomer("Lahore Traders");
    const first = await createNote(customer, "Asked for a sample of 50 units.");
    const retry = await createNote(customer, "Asked for a sample of 50 units.");
    expect(retry.duplicate).toBe(true);
    expect(retry.id).toBe(first.id);

    const listed = await callTool("list_notes", { customer });
    expect(listed.result?.structuredContent.notes).toHaveLength(1);
  });

  it("creates a new note after the original was deleted, even within the dedupe window", async () => {
    const customer = uniqueCustomer("Quetta Dry Goods");
    const first = await createNote(customer, "Same text twice.");
    await callTool("delete_note", { id: first.id });
    const second = await createNote(customer, "Same text twice.");
    expect(second.duplicate).toBe(false);
    expect(second.id).not.toBe(first.id);
  });

  it("normalises tags to lowercase and removes repeats", async () => {
    const created = await createNote(uniqueCustomer("Multan Mills"), "Tag test.", ["Pricing", "pricing"]);
    const read = await callTool("get_note", { id: created.id });
    expect(read.result?.structuredContent.tags).toEqual(["pricing"]);
  });

  it.each([
    ["an empty body", { customer: "A", body: "   " }, /body/],
    ["a body over 2000 characters", { customer: "A", body: "x".repeat(2001) }, /body/],
    ["a missing customer", { body: "Hello" }, /customer/],
    ["a customer over 80 characters", { customer: "c".repeat(81), body: "Hello" }, /customer/],
    ["more than 5 tags", { customer: "A", body: "Hello", tags: ["a", "b", "c", "d", "e", "f"] }, /5 tags/],
    ["a tag with spaces", { customer: "A", body: "Hello", tags: ["price list"] }, /tags/],
  ])("rejects %s with a message naming the problem", async (_label, args, pattern) => {
    const response = await callTool("create_note", args);
    expect(response.result?.isError).toBe(true);
    expect(text(response)).toMatch(pattern);
  });
});

describe("get_note and delete_note errors", () => {
  it.each(["get_note", "delete_note"])("%s on a missing ID points the model to list_notes", async (tool) => {
    const response = await callTool(tool, { id: MISSING_ID });
    expect(response.result?.isError).toBe(true);
    expect(text(response)).toContain("list_notes");
  });

  it.each(["get_note", "delete_note"])("%s rejects an ID in the wrong format", async (tool) => {
    const response = await callTool(tool, { id: "42" });
    expect(response.result?.isError).toBe(true);
    expect(text(response)).toMatch(/note_/);
  });
});

describe("list_notes", () => {
  it("lists newest first", async () => {
    const customer = uniqueCustomer("Sialkot Sports");
    const older = await createNote(customer, "First note.");
    await nextMillisecond();
    const newer = await createNote(customer, "Second note.");
    const ids = (await callTool("list_notes", { customer })).result?.structuredContent.notes.map(
      (n: { id: string }) => n.id,
    );
    expect(ids).toEqual([newer.id, older.id]);
  });

  it("filters by tag", async () => {
    const customer = uniqueCustomer("Faisalabad Textiles");
    const tagged = await createNote(customer, "Complained about late delivery.", ["complaint"]);
    await createNote(customer, "Happy with the new prices.", ["pricing"]);
    const listed = await callTool("list_notes", { customer, tag: "complaint" });
    expect(listed.result?.structuredContent.notes.map((n: { id: string }) => n.id)).toEqual([tagged.id]);
  });

  it("matches part of a customer name, ignoring case", async () => {
    const customer = uniqueCustomer("Hyderabad Hardware");
    const created = await createNote(customer, "Wants credit terms.");
    const listed = await callTool("list_notes", { customer: customer.toUpperCase().slice(0, 18) + customer.slice(18) });
    expect(listed.result?.structuredContent.notes.map((n: { id: string }) => n.id)).toContain(created.id);
  });

  it("pages through every note with nextCursor and never repeats one", async () => {
    const customer = uniqueCustomer("Peshawar Paper");
    const created = [];
    for (let i = 0; i < 5; i++) created.push((await createNote(customer, `Page test ${i}.`)).id);

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const response = await callTool("list_notes", { customer, limit: 2, ...(cursor ? { cursor } : {}) });
      seen.push(...response.result?.structuredContent.notes.map((n: { id: string }) => n.id));
      cursor = response.result?.structuredContent.nextCursor;
      if (!cursor) break;
      expect(text(response)).toContain(cursor);
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.sort()).toEqual(created.sort());
  });

  it("rejects a limit outside 1 to 50", async () => {
    const response = await callTool("list_notes", { limit: 500 });
    expect(response.result?.isError).toBe(true);
  });
});

describe("routing", () => {
  it("returns 404 for paths other than / and /mcp", async () => {
    expect((await exports.default.fetch("https://example.com/admin")).status).toBe(404);
  });
});
