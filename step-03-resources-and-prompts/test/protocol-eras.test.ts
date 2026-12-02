import { describe, expect, it } from "vitest";
import { callTool, rpc, uniqueCustomer, type Era } from "./helpers";

/**
 * Real clients speak either the 2026-07-28 revision ("modern", with a _meta
 * envelope and Mcp-Method / Mcp-Name headers on every request) or a 2025
 * revision ("legacy", served by the SDK's stateless fallback). The server must
 * behave the same for both, so the main flows run once per era.
 */
describe.each<Era>(["legacy", "modern"])("%s clients", (era) => {
  it("list the same tools, resource templates and prompt", async () => {
    const tools = (await rpc("tools/list", {}, 1, era)).result?.tools?.map((t) => t.name).sort();
    expect(tools).toEqual(["create_note", "delete_note", "get_note", "list_notes"]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const templates = (await rpc("resources/templates/list", {}, 1, era)).result as any;
    expect(templates.resourceTemplates).toHaveLength(2);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prompts = (await rpc("prompts/list", {}, 1, era)).result as any;
    expect(prompts.prompts.map((p: { name: string }) => p.name)).toEqual(["summarize_notes"]);
  });

  it("create a note, read it as a resource, then delete it", async () => {
    const customer = uniqueCustomer(`Era ${era}`);
    const created = await callTool("create_note", { customer, body: `Made by a ${era} client.` }, 1, era);
    const id = created.result?.structuredContent.id as string;
    expect(id).toMatch(/^note_/);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const read = (await rpc("resources/read", { uri: `note://${id}` }, 1, era)).result as any;
    expect(read.contents[0].text).toContain(`Made by a ${era} client.`);

    const deleted = await callTool("delete_note", { id }, 1, era);
    expect(deleted.result?.structuredContent).toEqual({ id, deleted: true });
  });

  it("return recoverable tool errors the same way", async () => {
    const response = await callTool("get_note", { id: "note_zzzzzzzzzzzzzzz" }, 1, era);
    expect(response.result?.isError).toBe(true);
    expect(response.result?.content?.[0]?.text).toContain("list_notes");
  });
});
