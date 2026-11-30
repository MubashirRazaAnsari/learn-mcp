# Step 01 Notes: Hello World MCP Server

**Live MCP URL:** https://learn-mcp-step-01.ansarimubashir47.workers.dev/mcp

## What I built

A remote MCP server on Cloudflare Workers, served over Streamable HTTP at `/mcp`, with two tools:

| Tool | Input | What it returns |
| --- | --- | --- |
| `greet` | `name` (required, 1 to 100 characters, trimmed) | A friendly greeting, as text and as structured content |
| `get_time` | `timezone` (optional IANA name, defaults to UTC) | Local time, weekday, UTC offset and the ISO UTC timestamp |

Screenshots: `claude.png` (Claude calling `greet`), `chatgpt.png` (ChatGPT calling `greet`) and `claude-2.png` (Claude choosing `get_time` on its own for "what time is it in Karachi?").

## How it works

- `src/index.ts` creates the MCP handler **once** with `createMcpHandler` from `agents/mcp/server`. It sends `/mcp` to the handler, shows a short note at `/`, and returns 404 for every other path.
- `src/server.ts` has `createServer()`, a **factory** that builds a brand-new `McpServer` (MCP SDK v2) for every request and registers both tools. Nothing about a request is kept in module scope.

**Why a factory, not one shared server.** A Worker isolate handles many requests at the same time. If one `McpServer` were created at module level and shared, data from one request could leak into another, and concurrent calls could interfere with each other. With a fresh server per request, every call is independent, and any copy of the Worker can answer any request. `test/stateless.test.ts` proves it: 20 concurrent `greet` calls each get their own name back.

## Choices I made beyond the step's README

- **Output schemas and structured content.** Both tools declare an `outputSchema` and return `structuredContent` alongside a short text summary, so clients get typed data, not just a sentence.
- **Tight input schemas.** `name` is trimmed and limited to 1 to 100 characters. `timezone` is limited to 64 characters and checked against the runtime's own timezone list.
- **Recoverable errors.** An unknown timezone returns `isError: true` with a message the model can act on. A likely typo gets a suggestion (`Asia/Karachy` → "Did you mean Asia/Karachi?"), but a city name such as `Lahore` gets no wild guess.
- **Correct annotations.** Both tools are `readOnlyHint: true` and `openWorldHint: false`. `greet` is idempotent (same input, same output); `get_time` is not, because its answer changes every second.
- **Server instructions and tool titles**, so the model knows when to use which tool.
- **17 tests instead of 1**, run inside the real Workers runtime: tool listing and metadata, five kinds of bad input, the UTC default, a fixed-instant format check, a half-hour offset (Asia/Kolkata), typo suggestions, and routing (404s).
- **Test package fix.** The README names `@cloudflare/vitest-pool-workers`, but that package has been renamed to `@cloudflare/vitest-plugin`. The old package bundles an older runtime that can't start a Worker with this step's `compatibility_date` (2026-11-30), and it pulled in 6 high-severity audit findings. The new package uses the same runtime as Wrangler, so tests run at the real date and `npm audit` reports 0 vulnerabilities.
- **Least-privilege installs.** npm 12 blocks install scripts by default. Only `esbuild` and `workerd` (which download their binaries) are allowed, in `allowScripts` in `package.json`.

## How to run it

From `step-01-hello-world/`:

```bash
npm install
npm run typecheck   # wrangler types && tsc
npm test            # 17 tests in the Workers runtime
npm run dev         # local server at http://localhost:8787/mcp
npm run inspect     # MCP Inspector: Streamable HTTP, http://localhost:8787/mcp
npm run deploy      # publishes learn-mcp-step-01 to workers.dev
```

No secrets are needed in this step, so there is no `.dev.vars.example`.

## Connecting a client

- **claude.ai / Claude Desktop:** Settings → Connectors → Add custom connector, paste the live MCP URL above.
- **ChatGPT:** Settings → Apps / Plugins, enable developer mode if needed, add a custom MCP server with the same URL, then mention it with `@` in a chat.

## What I would do differently next time

_To fill in after review._
