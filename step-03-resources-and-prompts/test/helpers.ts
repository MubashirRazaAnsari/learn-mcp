import { exports } from "cloudflare:workers";

/** The parts of a JSON-RPC response the tests look at. */
export interface RpcResponse {
  id: number;
  result?: {
    tools?: Array<{
      name: string;
      title?: string;
      description?: string;
      annotations?: Record<string, boolean>;
      outputSchema?: unknown;
    }>;
    content?: Array<{ type: string; text: string }>;
    // Tool outputs vary by tool, so tests narrow this themselves.
    structuredContent?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    isError?: boolean;
  };
  error?: { code: number; message: string };
}

/**
 * Which protocol revision the fake client speaks.
 * - "legacy": a 2025-era request (no envelope), served by the SDK's stateless fallback.
 * - "modern": a 2026-07-28 request, which carries protocol version, client
 *   capabilities and client info in `params._meta` on every call.
 */
export type Era = "legacy" | "modern";

export const MODERN_PROTOCOL = "2026-07-28";

/** Sends one JSON-RPC request to the Worker's /mcp endpoint, the way an MCP client does. */
export async function rpc(method: string, params: unknown, id = 1, era: Era = "legacy"): Promise<RpcResponse> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  let body = params;
  if (era === "modern") {
    // Modern requests repeat the method (and the tool, prompt or resource name) in
    // headers, so gateways can route and rate-limit without parsing the body.
    // The server rejects a request whose headers and body disagree.
    headers["mcp-protocol-version"] = MODERN_PROTOCOL;
    headers["mcp-method"] = method;
    const p = params as { name?: string; uri?: string };
    const name = p.name ?? p.uri;
    if (name) headers["mcp-name"] = name;
    body = {
      ...(params as Record<string, unknown>),
      _meta: {
        "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL,
        "io.modelcontextprotocol/clientCapabilities": {},
        "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
      },
    };
  }
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params: body }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return parseBody(await res.text());
}

export function callTool(name: string, args: Record<string, unknown>, id = 1, era: Era = "legacy") {
  return rpc("tools/call", { name, arguments: args }, id, era);
}

export function text(response: RpcResponse): string {
  return response.result?.content?.[0]?.text ?? "";
}

/**
 * Waits until the clock has moved on by at least one millisecond.
 *
 * Note IDs sort by creation time to the millisecond, and the Workers runtime
 * only advances Date.now() between I/O. Two notes created back to back can
 * share a millisecond, and then their order is decided by the random part of
 * the ID. Tests that check "newest first" call this between creates, so they
 * test real ordering instead of a coin toss.
 */
export async function nextMillisecond(): Promise<void> {
  const start = Date.now();
  while (Date.now() <= start) await new Promise((resolve) => setTimeout(resolve, 2));
}

/** A customer name no other test uses, so tests never see each other's notes. */
export function uniqueCustomer(label: string): string {
  return `${label} ${crypto.randomUUID().slice(0, 8)}`;
}

/** The handler may answer as plain JSON or as one server-sent event: accept both. */
function parseBody(body: string): RpcResponse {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed) as RpcResponse;
  const dataLine = trimmed.split("\n").find((line) => line.startsWith("data: "));
  if (!dataLine) throw new Error(`No JSON-RPC message in response: ${body}`);
  return JSON.parse(dataLine.slice("data: ".length)) as RpcResponse;
}
