import { describe, expect, it } from "vitest";
import { callTool, uniqueCustomer } from "./helpers";

describe("statelessness", () => {
  it("handles 20 concurrent create_note calls, each saving and reading back its own note", async () => {
    const customers = Array.from({ length: 20 }, (_, i) => uniqueCustomer(`Customer ${i}`));

    // Fire every create at once, so the requests overlap inside the same Worker.
    const created = await Promise.all(
      customers.map((customer, i) => callTool("create_note", { customer, body: `Note for ${customer}` }, i)),
    );

    const ids = created.map((r) => r.result?.structuredContent.id as string);
    expect(new Set(ids).size).toBe(20);

    // Each note must come back with its own customer: nothing leaked between requests.
    const read = await Promise.all(ids.map((id, i) => callTool("get_note", { id }, i)));
    read.forEach((response, i) => {
      expect(response.result?.structuredContent.customer).toBe(customers[i]);
      expect(response.result?.structuredContent.body).toBe(`Note for ${customers[i]}`);
    });
  });
});
