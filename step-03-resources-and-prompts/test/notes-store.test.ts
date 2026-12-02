import { describe, expect, it } from "vitest";
import { newNoteId } from "../src/notes-store";

describe("newNoteId", () => {
  it("has the documented format", () => {
    expect(newNoteId(new Date())).toMatch(/^note_[0-9a-z]{15}$/);
  });

  it("sorts newer notes before older ones, so KV lists them newest first", () => {
    const older = newNoteId(new Date("2026-01-01T00:00:00Z"));
    const newer = newNoteId(new Date("2026-06-01T00:00:00Z"));
    expect([older, newer].sort()).toEqual([newer, older]);
  });

  it("gives two notes made in the same millisecond different IDs", () => {
    const now = new Date();
    const ids = new Set(Array.from({ length: 100 }, () => newNoteId(now)));
    expect(ids.size).toBe(100);
  });
});
