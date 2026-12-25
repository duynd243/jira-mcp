# jira-mcp

A lightweight, **read-only** Model Context Protocol (MCP) server for Jira Cloud designed for minimal LLM context usage:

- **`jira_get_issue`** returns purpose-built **Markdown** by default (metadata, parent/subtasks/linked issues, ADF-to-Markdown description with tables, acceptance criteria, attachment list, extracted links, and recent comments). Pass `fields` (e.g. `["customfield_10010"]` or `["*all"]`) as an escape hatch to fetch raw selected fields in compact TOON.
- **All other 17 read-only tools** strip noisy Jira metadata (`avatarUrls`, `avatarURI`, `iconUrl`, `self`, `expand`, empty custom fields, raw ADF ASTs), default to compact field lists (`maxResults: 20`), and encode responses in **[TOON](https://github.com/toon-format/toon)**.
- **Strictly read-only by construction** — no `PUT`, `DELETE`, or write endpoints exist in the HTTP client or tool registry.

## Quick Start

### 1. Get Your API Token

Go to https://id.atlassian.com/manage-profile/security/api-tokens and create an API token.

### 2. Install & Compile

Requires [Bun](https://bun.sh/). Compile a standalone native executable with `bun compile`:

```bash
git clone <repo-url> jira-mcp
cd jira-mcp
bun install
bun run build
```

This outputs the compiled binary to `dist/jira-mcp`.

### 3. Configure Your MCP Client

Add to your Antigravity, Claude Desktop, Cursor, or other MCP client configuration:

```json
{
  "mcpServers": {
    "jira": {
      "command": "/path/to/jira-mcp/dist/jira-mcp",
      "env": {
        "JIRA_URL": "https://your-company.atlassian.net",
        "JIRA_USERNAME": "your.email@company.com",
        "JIRA_API_TOKEN": "your_api_token"
      }
    }
  }
}
```

> To run directly from source during development instead of the compiled binary, set `"command": "bun"` and `"args": ["/path/to/jira-mcp/src/index.ts"]`.

> If `JIRA_URL`, `JIRA_USERNAME`, and `JIRA_API_TOKEN` are already exported in your shell environment and inherited by your MCP client, you can omit the `env` block.

#### Supported Environment Variable Aliases

Compatible with both [`mcp-atlassian`](https://github.com/sooperset/mcp-atlassian) and [`@pi-stef/atlassian`](https://github.com/sfiorini/pi-stef/tree/main/packages/atlassian):

- **Base URL** (first set wins): `JIRA_URL`, `JIRA_BASE_URL`, `ATLASSIAN_BASE_URL`, `ATLASSIAN_DOMAIN`
- **Auth** (email + token, or pre-encoded Basic token):
  - Email: `JIRA_USERNAME`, `JIRA_EMAIL`, `ATLASSIAN_EMAIL`
  - Token: `JIRA_API_TOKEN`, `ATLASSIAN_API_TOKEN`
  - Or: `JIRA_BASIC_AUTH_TOKEN`

### 4. Start Using

Ask your AI assistant to:

- **"What is PROJ-123 about?"**
- **"Find open stories assigned to me in PROJ"**
- **"What is the active sprint on the PROJ board and list its issues?"**
- **"Check the recent changelog and available transitions for PROJ-123"**

## Tools (18 Read-Only)

| Tool                          | Format                           | Purpose                                                                     |
| ----------------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| `jira_get_issue`              | Markdown (or TOON with `fields`) | Full ticket context by default; raw selected fields when `fields` is passed |
| `jira_search_issues`          | TOON                             | Enhanced JQL search (`/rest/api/3/search/jql`)                              |
| `jira_list_projects`          | TOON                             | List/search projects                                                        |
| `jira_get_transitions`        | TOON                             | Available workflow transitions                                              |
| `jira_get_worklog`            | TOON                             | Issue worklogs                                                              |
| `jira_get_issue_link_types`   | TOON                             | Issue link types                                                            |
| `jira_get_project_versions`   | TOON                             | Project versions/releases                                                   |
| `jira_get_project_issues`     | TOON                             | Issues in a project                                                         |
| `jira_search_fields`          | TOON                             | Search Jira field definitions                                               |
| `jira_batch_get_changelogs`   | TOON                             | Bulk fetch issue changelogs                                                 |
| `jira_get_user_profile`       | TOON                             | User profile lookup                                                         |
| `jira_download_attachments`   | TOON                             | Download issue attachments locally                                          |
| `jira_get_agile_boards`       | TOON                             | List Agile boards                                                           |
| `jira_get_board_issues`       | TOON                             | Issues on a board                                                           |
| `jira_get_sprints_from_board` | TOON                             | Sprints on a board                                                          |
| `jira_get_sprint_issues`      | TOON                             | Issues in a sprint                                                          |
| `jira_get_backlog_issues`     | TOON                             | Backlog issues on a board                                                   |
| `jira_get_epic_issues`        | TOON                             | Issues in an epic                                                           |

## Development

```bash
bun test
bun run typecheck
bun run format
bun run build
bun run dev
```

## Security

Never share or commit API tokens. All tools are read-only (`readOnlyHint: true`) and never log credential values.

## Credits & Acknowledgments

- [`@pi-stef/atlassian`](https://github.com/sfiorini/pi-stef/tree/main/packages/atlassian) (`sfiorini/pi-stef`, MIT) — inspiration and design for the `jira_issue` Markdown renderer, ADF conversion, link extraction, and Jira Platform/Software client structure.
- [`sooperset/mcp-atlassian`](https://github.com/sooperset/mcp-atlassian) — reference Jira MCP server and environment variable conventions (`JIRA_URL`, `JIRA_USERNAME`, `JIRA_API_TOKEN`).
- [`toon-format/toon`](https://github.com/toon-format/toon) — compact Token-Oriented Object Notation encoding used for structured tool responses.
- [`modelcontextprotocol/typescript-sdk`](https://github.com/modelcontextprotocol/typescript-sdk) — official Model Context Protocol TypeScript SDK.

## License

MIT - See [LICENSE](LICENSE). Not an official Atlassian product.
