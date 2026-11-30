import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export const SERVER_NAME = "learn-mcp-step-01";
export const SERVER_VERSION = "1.0.0";

/**
 * Builds a brand-new MCP server for ONE request.
 *
 * Why a factory: the Worker may run many requests at once in the same isolate.
 * If one McpServer were shared at module level, anything a request stored on it
 * could leak into another request. A fresh server per request keeps every call
 * independent, so any copy of the Worker can answer any request.
 */
export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      // Instructions are shown to the model once, so it knows when to use each tool.
      instructions:
        "Stockroom demo server. Use `greet` to welcome a person by name. " +
        "Use `get_time` whenever the user asks for the current time or date, " +
        "passing an IANA timezone (for example Asia/Karachi) if they name a place.",
    },
  );

  registerGreet(server);
  registerGetTime(server);
  return server;
}

// ---------------------------------------------------------------------------
// greet
// ---------------------------------------------------------------------------

function registerGreet(server: McpServer): void {
  server.registerTool(
    "greet",
    {
      title: "Greet a person",
      description:
        "Return a short, friendly greeting for one person. Use when the user asks to greet, " +
        "welcome or say hello to someone. Pass only the person's name, not a whole sentence.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1, "name must not be empty")
          .max(100, "name must be 100 characters or fewer")
          .describe("The person's name, for example \"Ayesha\"."),
      }),
      outputSchema: z.object({
        name: z.string().describe("The name that was greeted, after trimming spaces."),
        greeting: z.string().describe("The full greeting text."),
      }),
      // It only builds a string: it changes nothing and reaches no outside system.
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const output = { name, greeting: `Hello, ${name}! Welcome to Stockroom.` };
      return {
        content: [{ type: "text", text: output.greeting }],
        structuredContent: output,
      };
    },
  );
}

// ---------------------------------------------------------------------------
// get_time
// ---------------------------------------------------------------------------

function registerGetTime(server: McpServer): void {
  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Return the current date and time in one timezone. Use when the user asks what time or " +
        "date it is, optionally somewhere specific. Defaults to UTC when no timezone is given.",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .optional()
          .describe(
            "An IANA timezone name such as \"Asia/Karachi\", \"Europe/London\" or \"America/New_York\". " +
              "Leave out for UTC. City names alone (\"Lahore\") are not valid: map them to a zone first.",
          ),
      }),
      outputSchema: z.object({
        timezone: z.string().describe("The IANA timezone used."),
        localTime: z.string().describe("Local date and time, formatted YYYY-MM-DD HH:mm:ss."),
        weekday: z.string().describe("Local day of the week, for example Monday."),
        utcOffset: z.string().describe("Offset from UTC, for example +05:00."),
        isoUtc: z.string().describe("The same instant as an ISO 8601 UTC timestamp."),
      }),
      // Not idempotent: the answer changes every second.
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const zone = timezone ?? "UTC";

      if (!isValidTimeZone(zone)) {
        // A recoverable error: the model reads it and can retry with a fixed zone.
        const suggestion = closestTimeZone(zone);
        const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown timezone "${zone}".${hint} Use an IANA name like "Asia/Karachi", or leave it out for UTC.`,
            },
          ],
        };
      }

      const output = describeTime(new Date(), zone);
      return {
        content: [
          {
            type: "text",
            text: `It is ${output.weekday}, ${output.localTime} in ${output.timezone} (UTC${output.utcOffset}).`,
          },
        ],
        structuredContent: output,
      };
    },
  );
}

/** Exported for tests: formats one instant in one timezone. */
export function describeTime(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "long",
    timeZoneName: "longOffset",
  }).formatToParts(now);

  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  // longOffset gives "GMT+05:00", or just "GMT" for UTC itself.
  const offset = part("timeZoneName").replace("GMT", "") || "+00:00";

  return {
    timezone: timeZone,
    localTime: `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}:${part("second")}`,
    weekday: part("weekday"),
    utcOffset: offset,
    isoUtc: now.toISOString(),
  };
}

/** The runtime itself is the source of truth for which zones exist. */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Suggests the nearest real zone for a typo such as "Asia/Karachy". */
export function closestTimeZone(input: string): string | undefined {
  const zones = Intl.supportedValuesOf("timeZone");
  const target = input.toLowerCase();
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const zone of zones) {
    const d = editDistance(target, zone.toLowerCase());
    if (d < bestDistance) {
      bestDistance = d;
      best = zone;
    }
  }
  // Only suggest when it is a plausible typo, not a wild guess.
  return bestDistance <= 3 ? best : undefined;
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = curr;
  }
  return prev[b.length]!;
}
