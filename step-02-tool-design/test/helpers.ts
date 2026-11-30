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

/** Sends one JSON-RPC request to the Worker's /mcp endpoint, the way an MCP client does. */
export async function rpc(method: string, params: unknown, id = 1): Promise<RpcResponse> {
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return parseBody(await res.text());
}

export function callTool(name: string, args: Record<string, unknown>, id = 1) {
  return rpc("tools/call", { name, arguments: args }, id);
}

export function text(response: RpcResponse): string {
  return response.result?.content?.[0]?.text ?? "";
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
