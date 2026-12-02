import { createMcpHandler } from "agents/mcp/server";
import { createServer, SERVER_NAME } from "./server";

/**
 * Created ONCE, when the Worker starts. The handler itself holds no request
 * data: for every request it calls the factory, which builds a fresh
 * McpServer, answers that one request, and is then thrown away.
 *
 * The factory hands each server a way to announce "the notes changed". It goes
 * through the handler's `notify` controls, which publish to clients holding an
 * open `subscriptions/listen` stream on this handler (see NOTES.md for the limits).
 */
const mcpHandler = createMcpHandler(
  () =>
    createServer({
      notesChanged(uri) {
        mcpHandler.notify.resourcesChanged(); // a note appeared or disappeared from resources/list
        mcpHandler.notify.resourceUpdated(uri); // anyone watching this one note should re-read it
      },
    }),
  { route: "/mcp" },
);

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
