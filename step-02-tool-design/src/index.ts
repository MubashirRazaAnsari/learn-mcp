import { createMcpHandler } from "agents/mcp/server";
import { createServer, SERVER_NAME } from "./server";

/**
 * Created ONCE, when the Worker starts. The handler itself holds no request
 * data: for every request it calls `createServer`, which builds a fresh
 * McpServer, answers that one request, and is then thrown away.
 */
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }

    // A tiny landing page, so opening the Worker URL in a browser explains itself.
    if (pathname === "/") {
      return new Response(`${SERVER_NAME}: MCP endpoint is at /mcp\n`, {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return new Response("Not found\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
