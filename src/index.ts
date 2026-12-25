#!/usr/bin/env bun
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { registerJiraTools } from "./tools.js";

export function createJiraMcpServer(): McpServer {
  const server = new McpServer(
    {
      name: "jira-mcp",
      version: "0.1.0",
    },
    {
      instructions:
        "Read-only Jira Cloud server. Use `jira_get_issue` to read a ticket (returns compact Markdown with description, links, attachments, and recent comments by default; pass `fields` for raw TOON fields). Use `jira_search_issues` for JQL queries.",
    },
  );

  registerJiraTools(server);
  return server;
}

async function main(): Promise<void> {
  const server = createJiraMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(
    "jira-mcp fatal error:",
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
