/**
 * All reads and writes of notes go through this one module, so the KV key
 * layout lives in one place. In step 4 every key gains a company prefix
 * (org:<orgId>:...), and only this file has to change.
 */

export const NOTE_ID_PATTERN = /^note_[0-9a-z]{15}$/;

/** The resource address of one note. */
export function noteUri(id: string): string {
  return `note://${id}`;
}

/** The resource address of all of one customer's notes. Spaces etc. are percent-encoded. */
export function customerNotesUri(customer: string): string {
  return `notes://customer/${encodeURIComponent(customer)}`;
}

const NOTE_PREFIX = "note:";
const DEDUPE_PREFIX = "dedupe:";
/** A repeat of the same note within this window returns the original instead of a copy. */
const DEDUPE_WINDOW_SECONDS = 600;
const PREVIEW_LENGTH = 120;

export interface Note {
  id: string;
  customer: string;
  body: string;
  tags: string[];
  createdAt: string;
}

/** Stored as KV metadata, so listing never has to fetch every note's body. */
export interface NoteSummary {
  id: string;
  customer: string;
  tags: string[];
  createdAt: string;
  preview: string;
}

type SummaryMetadata = Omit<NoteSummary, "id">;

export interface NewNote {
  customer: string;
  body: string;
  tags: string[];
}

export interface ListOptions {
  limit: number;
  cursor?: string;
  customer?: string;
  tag?: string;
}

export interface ListResult {
  notes: NoteSummary[];
  nextCursor?: string;
}

export class NotesStore {
  constructor(private readonly kv: KVNamespace) {}

  /**
   * Creates a note, unless the same customer and body were saved in the last
   * ten minutes: models sometimes retry a call, and a retry must not duplicate.
   */
  async create(input: NewNote, now = new Date()): Promise<{ note: Note; duplicate: boolean }> {
    const dedupeKey = DEDUPE_PREFIX + (await fingerprint(input.customer, input.body));
    const existingId = await this.kv.get(dedupeKey);
    if (existingId) {
      const existing = await this.get(existingId);
      if (existing) return { note: existing, duplicate: true };
    }

    const note: Note = { id: newNoteId(now), ...input, createdAt: now.toISOString() };
    const metadata: SummaryMetadata = {
      customer: note.customer,
      tags: note.tags,
      createdAt: note.createdAt,
      preview: preview(note.body),
    };
    await this.kv.put(NOTE_PREFIX + note.id, JSON.stringify(note), { metadata });
    await this.kv.put(dedupeKey, note.id, { expirationTtl: DEDUPE_WINDOW_SECONDS });
    return { note, duplicate: false };
  }

  async get(id: string): Promise<Note | null> {
    return this.kv.get<Note>(NOTE_PREFIX + id, "json");
  }

  /** Returns false when there was nothing to delete. */
  async delete(id: string): Promise<boolean> {
    const key = NOTE_PREFIX + id;
    // KV delete succeeds even for a missing key, so check first to report it honestly.
    if ((await this.kv.get(key)) === null) return false;
    await this.kv.delete(key);
    return true;
  }

  /**
   * Lists notes newest first, one KV page at a time. Filters apply within the
   * page, so a filtered page can hold fewer than `limit` notes even when more
   * match later: the caller follows `nextCursor` until it is absent.
   */
  async list(options: ListOptions): Promise<ListResult> {
    const page = await this.kv.list<SummaryMetadata>({
      prefix: NOTE_PREFIX,
      limit: options.limit,
      cursor: options.cursor,
    });

    const customer = options.customer?.toLowerCase();
    const notes: NoteSummary[] = [];
    for (const key of page.keys) {
      if (!key.metadata) continue;
      const summary: NoteSummary = { id: key.name.slice(NOTE_PREFIX.length), ...key.metadata };
      if (customer && !summary.customer.toLowerCase().includes(customer)) continue;
      if (options.tag && !summary.tags.includes(options.tag)) continue;
      notes.push(summary);
    }

    return page.list_complete ? { notes } : { notes, nextCursor: page.cursor };
  }

  /**
   * Distinct customer names among the newest `scan` notes, with how many notes
   * each has. One KV list call: names and counts come from the metadata.
   */
  async customers(scan = 1000): Promise<Array<{ customer: string; count: number; latest: string }>> {
    const page = await this.kv.list<SummaryMetadata>({ prefix: NOTE_PREFIX, limit: scan });
    const byName = new Map<string, { customer: string; count: number; latest: string }>();
    for (const key of page.keys) {
      if (!key.metadata) continue;
      const k = key.metadata.customer.toLowerCase();
      const entry = byName.get(k);
      // Keys come newest first, so the first one seen for a customer is the latest.
      if (entry) entry.count++;
      else byName.set(k, { customer: key.metadata.customer, count: 1, latest: key.metadata.createdAt });
    }
    return [...byName.values()];
  }

  /**
   * The newest `max` notes whose customer matches exactly (ignoring case),
   * with full text. Scans up to `scan` notes so one busy customer can't make it slow.
   */
  async forCustomer(customer: string, max = 20, scan = 1000): Promise<Note[]> {
    const wanted = customer.toLowerCase();
    const page = await this.kv.list<SummaryMetadata>({ prefix: NOTE_PREFIX, limit: scan });
    const ids = page.keys
      .filter((k) => k.metadata?.customer.toLowerCase() === wanted)
      .slice(0, max)
      .map((k) => k.name.slice(NOTE_PREFIX.length));
    const notes = await Promise.all(ids.map((id) => this.get(id)));
    return notes.filter((n): n is Note => n !== null);
  }
}

/**
 * IDs sort newest first, because KV lists keys in alphabetical order:
 * the first 9 characters count DOWN as time goes on, then 6 random ones
 * keep two notes made in the same millisecond apart.
 */
export function newNoteId(now: Date): string {
  const MAX_TIME = 36 ** 9 - 1;
  const timePart = (MAX_TIME - now.getTime()).toString(36).padStart(9, "0");
  const randomPart = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join("");
  return `note_${timePart}${randomPart}`;
}

function preview(body: string): string {
  const oneLine = body.replace(/\s+/g, " ").trim();
  return oneLine.length > PREVIEW_LENGTH ? `${oneLine.slice(0, PREVIEW_LENGTH - 1)}…` : oneLine;
}

async function fingerprint(customer: string, body: string): Promise<string> {
  const data = new TextEncoder().encode(`${customer.toLowerCase()}\n${body}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
