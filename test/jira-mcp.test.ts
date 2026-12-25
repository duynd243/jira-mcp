import assert from "node:assert/strict";
import { describe, it } from "bun:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { adfToMarkdown } from "../src/adf.js";
import { JiraAuth } from "../src/auth.js";
import { compactJiraData, formatToonOutput } from "../src/compact.js";
import {
  getJiraIssueContext,
  renderJiraIssueMarkdown,
  type JiraContextClient,
} from "../src/jira-context.js";
import { registerJiraTools } from "../src/tools.js";

describe("JiraAuth", () => {
  it("supports mcp-atlassian env vars (JIRA_URL, JIRA_USERNAME, JIRA_API_TOKEN)", () => {
    const auth = new JiraAuth({
      JIRA_URL: "https://example.atlassian.net/",
      JIRA_USERNAME: "alice@example.com",
      JIRA_API_TOKEN: "secret-token",
    });
    const config = auth.getConfig();
    assert.equal(config.baseUrl, "https://example.atlassian.net");
    assert.equal(
      config.authHeader,
      `Basic ${Buffer.from("alice@example.com:secret-token").toString("base64")}`,
    );
  });

  it("supports @pi-stef/atlassian env vars (ATLASSIAN_DOMAIN, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN)", () => {
    const auth = new JiraAuth({
      ATLASSIAN_DOMAIN: "example.atlassian.net",
      ATLASSIAN_EMAIL: "bob@example.com",
      ATLASSIAN_API_TOKEN: "secret-2",
    });
    const config = auth.getConfig();
    assert.equal(config.baseUrl, "https://example.atlassian.net");
    assert.equal(
      config.authHeader,
      `Basic ${Buffer.from("bob@example.com:secret-2").toString("base64")}`,
    );
  });

  it("supports JIRA_BASIC_AUTH_TOKEN fallback", () => {
    const auth = new JiraAuth({
      JIRA_BASE_URL: "https://example.atlassian.net",
      JIRA_BASIC_AUTH_TOKEN: "dXNlcjp0b2tlbg==",
    });
    assert.equal(auth.getAuthHeader(), "Basic dXNlcjp0b2tlbg==");
  });

  it("throws without leaking secret values when incomplete", () => {
    const auth = new JiraAuth({
      JIRA_URL: "https://example.atlassian.net",
      JIRA_API_TOKEN: "super-secret-value-12345",
    });
    assert.throws(
      () => auth.getConfig(),
      (err: Error) => {
        assert.ok(!err.message.includes("super-secret-value-12345"));
        return /Missing Jira credentials/.test(err.message);
      },
    );
  });
});

describe("adfToMarkdown", () => {
  it("renders headings, marks, lists, tables, code blocks, and mentions", () => {
    const doc = {
      type: "doc",
      version: 1,
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Requirements" }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Assign to " },
            { type: "mention", attrs: { text: "@Alex" } },
            { type: "text", text: " with " },
            { type: "text", text: "priority", marks: [{ type: "strong" }] },
            { type: "text", text: " and " },
            { type: "text", text: "RULE-1", marks: [{ type: "code" }] },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Region" }],
                    },
                  ],
                },
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Team" }],
                    },
                  ],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "US" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Team US" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Rule 1" }],
                },
              ],
            },
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Rule 2" }],
                },
              ],
            },
          ],
        },
      ],
    };

    const md = adfToMarkdown(doc);
    assert.ok(md.includes("## Requirements"));
    assert.ok(md.includes("Assign to @Alex with **priority** and `RULE-1`"));
    assert.ok(md.includes("| Region | Team |"));
    assert.ok(md.includes("| --- | --- |"));
    assert.ok(md.includes("| US | Team US |"));
    assert.ok(md.includes("- Rule 1\n- Rule 2"));
  });
});

describe("compactJiraData & formatToonOutput", () => {
  it("strips avatarUrls, self, iconUrl, expand, null/empty values and converts ADF", () => {
    const raw = {
      expand: "renderedFields,names",
      id: "10001",
      self: "https://example.atlassian.net/rest/api/3/issue/10001",
      key: "PROJ-1",
      fields: {
        summary: "Test issue",
        customfield_10001: null,
        customfield_10002: [],
        assignee: {
          self: "https://example.atlassian.net/rest/api/3/user?accountId=123",
          accountId: "123",
          emailAddress: "alice@example.com",
          avatarUrls: {
            "48x48": "https://avatar/48",
            "24x24": "https://avatar/24",
          },
          displayName: "Alice",
          accountType: "atlassian",
        },
        status: {
          self: "https://example.atlassian.net/rest/api/3/status/3",
          iconUrl: "https://example.atlassian.net/icon.png",
          name: "In Progress",
          statusCategory: {
            self: "https://example.atlassian.net/rest/api/3/statuscategory/4",
            id: 4,
            key: "indeterminate",
            colorName: "yellow",
            name: "In Progress",
          },
        },
        description: {
          type: "doc",
          version: 1,
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Hello ADF" }],
            },
          ],
        },
      },
    };

    const compacted = compactJiraData(raw) as Record<string, unknown>;
    const serialized = JSON.stringify(compacted);
    assert.ok(!serialized.includes("avatarUrls"));
    assert.ok(!serialized.includes("iconUrl"));
    assert.ok(!serialized.includes("https://example.atlassian.net/rest/api"));
    assert.ok(!serialized.includes("customfield_10001"));
    assert.ok(!serialized.includes("alice@example.com"));
    assert.ok(serialized.includes("Hello ADF"));

    const toon = formatToonOutput(raw);
    assert.ok(toon.includes("PROJ-1"));
    assert.ok(toon.includes("Hello ADF"));
    assert.ok(!toon.includes("avatarUrls"));
  });

  it("keeps emailAddress when keepEmail=true", () => {
    const compacted = compactJiraData(
      {
        accountId: "123",
        displayName: "Alice",
        emailAddress: "alice@example.com",
        avatarUrls: { "48x48": "x" },
      },
      { keepEmail: true },
    ) as Record<string, unknown>;
    assert.equal(compacted.emailAddress, "alice@example.com");
    assert.equal("avatarUrls" in compacted, false);
  });

  it("returns explicit empty indicator for empty arrays/objects and preserves empty collection keys", () => {
    assert.equal(formatToonOutput([]), "[]");
    assert.equal(formatToonOutput({}), "{}");
    const emptySearch = formatToonOutput({ issues: [], isLast: true });
    assert.ok(emptySearch.includes("issues: []"));
    assert.ok(emptySearch.includes("isLast: true"));
  });
});

describe("getJiraIssueContext & renderJiraIssueMarkdown", () => {
  it("renders clean Markdown matching jira_issue style", async () => {
    const mockClient: JiraContextClient = {
      baseUrl: "https://example.atlassian.net",
      async getIssue() {
        return {
          id: "42",
          key: "TEST-42",
          names: { customfield_10100: "Acceptance Criteria" },
          fields: {
            summary: "Add team assignment",
            issuetype: { name: "Story" },
            status: { name: "Ready for QA" },
            priority: { name: "Medium" },
            assignee: { displayName: "Alice" },
            reporter: { displayName: "Bob" },
            created: "2026-09-10T03:44:59.000+0700",
            updated: "2026-12-07T21:52:35.000+0700",
            labels: ["backend"],
            description: {
              type: "doc",
              version: 1,
              content: [
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "Create 6 teams. See TEST-10." },
                  ],
                },
              ],
            },
            customfield_10100: "All 6 teams created in QA",
            attachment: [
              {
                id: "99",
                filename: "shot.png",
                mimeType: "image/png",
                size: 20480,
              },
            ],
          },
        };
      },
      async getComments() {
        return {
          comments: [
            {
              id: "1",
              author: { displayName: "Carol" },
              created: "2026-12-07T05:17:05.098-0500",
              body: {
                type: "doc",
                version: 1,
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Updated config." }],
                  },
                ],
              },
            },
          ],
        };
      },
    };

    const ctx = await getJiraIssueContext({ key: "TEST-42" }, mockClient);
    const md = renderJiraIssueMarkdown(ctx);

    assert.ok(md.includes("# TEST-42: Add team assignment"));
    assert.ok(md.includes("- Status: Ready for QA"));
    assert.ok(md.includes("## Description\n\nCreate 6 teams. See TEST-10."));
    assert.ok(
      md.includes("## Acceptance Criteria\n\nAll 6 teams created in QA"),
    );
    assert.ok(
      md.includes("## Attachments\n- shot.png (id: 99, image/png, 20 KB)"),
    );
    assert.ok(md.includes("## Related Jira Keys From Text\n- TEST-10"));
    assert.ok(
      md.includes("### Carol (2026-12-07 05:17 -0500)\n\nUpdated config."),
    );
  });
});

describe("MCP tool registration", () => {
  it("registers all 18 read-only tools with readOnlyHint=true and zero write tools", async () => {
    const server = new McpServer({ name: "jira-mcp-test", version: "0.1.0" });
    registerJiraTools(server);

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "0.1.0" });

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();

    assert.equal(names.length, 18);
    assert.ok(names.includes("jira_get_issue"));
    assert.ok(!names.includes("jira_issue"));
    assert.ok(names.includes("jira_search_issues"));
    assert.ok(
      !names.some((n) =>
        /create_|update_|delete_|transition_issue|add_|remove_|move_|rank_|link_to/.test(
          n,
        ),
      ),
    );

    for (const tool of tools) {
      assert.equal(
        tool.annotations?.readOnlyHint,
        true,
        `${tool.name} should have readOnlyHint=true`,
      );
    }

    await client.close();
    await server.close();
  });
});
