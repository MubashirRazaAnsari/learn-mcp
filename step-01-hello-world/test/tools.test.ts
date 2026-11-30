import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { closestTimeZone, describeTime, isValidTimeZone } from "../src/server";
import { callTool, rpc } from "./helpers";

describe("tools/list", () => {
  it("lists both tools with titles, output schemas and read-only annotations", async () => {
    const response = await rpc("tools/list", {});
    const tools = response.result?.tools ?? [];

    expect(tools.map((t) => t.name).sort()).toEqual(["get_time", "greet"]);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.outputSchema).toBeTruthy();
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.annotations?.destructiveHint).toBe(false);
    }
  });
});

describe("greet", () => {
  it("trims the name and greets it", async () => {
    const response = await callTool("greet", { name: "  Ayesha  " });
    expect(response.result?.structuredContent).toEqual({
      name: "Ayesha",
      greeting: "Hello, Ayesha! Welcome to Stockroom.",
    });
  });

  it.each([
    ["an empty name", { name: "" }],
    ["a name of only spaces", { name: "   " }],
    ["a name over 100 characters", { name: "x".repeat(101) }],
    ["a missing name", {}],
    ["a name that is not a string", { name: 42 }],
  ])("returns a recoverable error for %s", async (_label, args) => {
    const response = await callTool("greet", args);
    expect(response.result?.isError).toBe(true);
    expect(response.result?.content?.[0]?.text).toMatch(/name/i);
  });
});

describe("get_time", () => {
  it("defaults to UTC when no timezone is given", async () => {
    const response = await callTool("get_time", {});
    expect(response.result?.structuredContent?.timezone).toBe("UTC");
    expect(response.result?.structuredContent?.utcOffset).toBe("+00:00");
  });

  it("returns Karachi time at UTC+05:00", async () => {
    const response = await callTool("get_time", { timezone: "Asia/Karachi" });
    const out = response.result?.structuredContent;
    expect(out?.timezone).toBe("Asia/Karachi");
    expect(out?.utcOffset).toBe("+05:00");
    expect(out?.localTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it("suggests the right zone for a typo", async () => {
    const response = await callTool("get_time", { timezone: "Asia/Karachy" });
    expect(response.result?.isError).toBe(true);
    expect(response.result?.content?.[0]?.text).toContain('Did you mean "Asia/Karachi"');
  });

  it("rejects a city name without a wild guess", async () => {
    const response = await callTool("get_time", { timezone: "Lahore" });
    expect(response.result?.isError).toBe(true);
    expect(response.result?.content?.[0]?.text).not.toContain("Did you mean");
  });
});

describe("time helpers", () => {
  it("formats a fixed instant correctly", () => {
    const out = describeTime(new Date("2026-01-15T10:00:00Z"), "Asia/Karachi");
    expect(out).toEqual({
      timezone: "Asia/Karachi",
      localTime: "2026-01-15 15:00:00",
      weekday: "Thursday",
      utcOffset: "+05:00",
      isoUtc: "2026-01-15T10:00:00.000Z",
    });
  });

  it("handles half-hour offsets", () => {
    expect(describeTime(new Date("2026-01-15T10:00:00Z"), "Asia/Kolkata").utcOffset).toBe("+05:30");
  });

  it("validates zones and suggests near misses only", () => {
    expect(isValidTimeZone("Europe/London")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(closestTimeZone("Europe/Londn")).toBe("Europe/London");
    expect(closestTimeZone("completely-wrong")).toBeUndefined();
  });
});

describe("routing", () => {
  it("returns 404 for paths other than / and /mcp", async () => {
    const res = await exports.default.fetch("https://example.com/admin");
    expect(res.status).toBe(404);
  });

  it("explains itself at /", async () => {
    const res = await exports.default.fetch("https://example.com/");
    expect(await res.text()).toContain("/mcp");
  });
});
