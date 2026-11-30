import { describe, expect, it } from "vitest";
import { callTool } from "./helpers";

describe("statelessness", () => {
  it("answers 20 concurrent greet calls, each with its own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `Customer-${i}`);

    // Fire all requests at once, so they overlap inside the same Worker.
    const responses = await Promise.all(names.map((name, i) => callTool("greet", { name }, i)));

    responses.forEach((response, i) => {
      expect(response.id).toBe(i);
      expect(response.result?.isError).toBeFalsy();
      expect(response.result?.structuredContent?.name).toBe(names[i]);
      expect(response.result?.content?.[0]?.text).toContain(names[i]);
    });
  });
});
