# Step 00: Readiness Check Results

## Tool versions

| Tool | Version |
| --- | --- |
| node | v26.13.1 |
| npm | 12.0.2 |
| git | 2.45.0.windows.1 |
| wrangler (via npx) | 4.169.1 |

Bundled skills available: `build-mcp-server`, `build-mcp-app`, `build-mcpb`.

## Checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Pending: commit, tag `step-00-done` and push this file in GitHub Desktop | |
| 2. The terminal | Yes (round 2): a variable set with `$env:` lives only in that terminal session | |
| 3. Reading TypeScript | Yes (round 2): validation fails before any request is sent; a non-2xx status returns an error; without `await`, `res` is a pending Promise | |
| 4. HTTP, JSON and APIs | Yes (round 2): read a 401, the JSON content-type and the need for an `Authorization: Bearer <token>` header | |
| 5. SQL basics | Partly (round 2): keys right; filtered the right rows but didn't apply `GROUP BY`/`SUM` (answer: Rice 5, Sugar 4) | To read before step 5: 19.3 "Count rows, or count values" |
| 6. Keeping secrets safe | Yes (round 2): `.dev.vars` locally, `wrangler secret put` in production, rotate first. Note: always commit `.dev.vars.example`, because the fork is public | |
| 7. Working with Claude in a Claude project | Mostly: using the Code tab of Claude Desktop (fallback), plus Codex for second reviews; still to check which permissions each tool really has | 12.3, 12.8 (optional) |

## Next

Commit, tag `step-00-done` and push in GitHub Desktop (check 1), then start Step 01. Re-read 19.3 before step 5.
