import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { formatToonOutput, type CompactOptions } from "./compact.js";
import { errorMessage } from "./helpers.js";
import {
  getJiraIssueContext,
  renderJiraIssueMarkdown,
} from "./jira-context.js";
import { JiraPlatformClient } from "./jira-platform-client.js";
import { JiraSoftwareClient } from "./jira-software-client.js";

export const DEFAULT_ISSUE_FIELDS = [
  "summary",
  "status",
  "issuetype",
  "priority",
  "assignee",
  "reporter",
  "creator",
  "parent",
  "subtasks",
  "issuelinks",
  "labels",
  "components",
  "fixVersions",
  "created",
  "updated",
];

export const DEFAULT_LIST_FIELDS = [
  "summary",
  "status",
  "issuetype",
  "priority",
  "assignee",
  "labels",
  "updated",
];

export const DEFAULT_MAX_RESULTS = 20;

export interface RegisterJiraToolsDeps {
  platform?: JiraPlatformClient;
  software?: JiraSoftwareClient;
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const boardTypeSchema = z.enum(["scrum", "kanban", "simple"]);
const sprintStateSchema = z.enum(["future", "active", "closed"]);

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

function errorResult(error: unknown) {
  return {
    content: [{ type: "text" as const, text: `Error: ${errorMessage(error)}` }],
    isError: true,
  };
}

function registerToonTool<TShape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  description: string,
  inputSchema: TShape,
  handler: (
    args: z.infer<z.ZodObject<TShape>>,
    signal?: AbortSignal,
  ) => Promise<unknown>,
  compactOptions?: CompactOptions,
): void {
  const schema: z.ZodType = z.object(inputSchema);
  server.registerTool(
    name,
    {
      description,
      inputSchema: schema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        const result = await handler(
          args as z.infer<z.ZodObject<TShape>>,
          extra.signal,
        );
        return textResult(formatToonOutput(result, compactOptions));
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}

export function registerJiraTools(
  server: McpServer,
  deps: RegisterJiraToolsDeps = {},
): void {
  const jira = deps.platform ?? new JiraPlatformClient();
  const software = deps.software ?? new JiraSoftwareClient();

  // 1. Primary ticket tool: rich Markdown by default, raw-field TOON escape hatch when `fields` is provided
  server.registerTool(
    "jira_get_issue",
    {
      description:
        'Get a Jira issue by key or ID. By default returns compact Markdown context (metadata, parent/subtasks/linked issues, description, acceptance criteria, attachments, extracted links, and recent comments). Pass `fields` (e.g. ["customfield_10010"] or ["*all"]) to return raw selected fields in compact TOON format instead.',
      inputSchema: {
        key: z
          .string()
          .min(1)
          .optional()
          .describe("Jira issue key or ID (e.g. PROJ-123)"),
        issueKey: z
          .string()
          .min(1)
          .optional()
          .describe("Alias for `key` (Jira issue key or ID)"),
        issueIdOrKey: z
          .string()
          .min(1)
          .optional()
          .describe("Alias for `key` (Jira issue key or ID)"),
        issue_key: z
          .string()
          .min(1)
          .optional()
          .describe("Alias for `key` (Jira issue key or ID)"),
        includeComments: z
          .boolean()
          .optional()
          .describe("Include recent comments in Markdown mode (default: true)"),
        maxComments: z
          .number()
          .int()
          .min(0)
          .max(100)
          .optional()
          .describe(
            "Maximum number of recent comments in Markdown mode (default: 5)",
          ),
        fields: z
          .array(z.string())
          .optional()
          .describe(
            'Escape hatch: explicit Jira fields to fetch (or ["*all"]). When set, returns compact TOON instead of Markdown.',
          ),
        expand: z
          .array(z.string())
          .optional()
          .describe("Optional Jira expansions (used when fetching raw fields)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args, extra) => {
      try {
        const issueKey =
          args.key ?? args.issueKey ?? args.issueIdOrKey ?? args.issue_key;
        if (!issueKey) {
          throw new Error(
            "Missing required Jira issue key. Provide `key` (e.g. PROJ-123).",
          );
        }
        if (
          (args.fields && args.fields.length > 0) ||
          (args.expand && args.expand.length > 0)
        ) {
          const result = await jira.getIssue({
            issueIdOrKey: issueKey,
            fields: args.fields ?? DEFAULT_ISSUE_FIELDS,
            expand: args.expand,
            signal: extra.signal,
          });
          return textResult(formatToonOutput(result));
        }
        const context = await getJiraIssueContext(
          {
            key: issueKey,
            includeComments: args.includeComments,
            maxComments: args.maxComments,
            signal: extra.signal,
          },
          jira,
        );
        return textResult(renderJiraIssueMarkdown(context));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  // 3. Enhanced JQL search
  registerToonTool(
    server,
    "jira_search_issues",
    "Search Jira issues using enhanced JQL search (/rest/api/3/search/jql) with nextPageToken pagination. Defaults to compact issue fields.",
    {
      jql: z.string().min(1).describe("JQL query string"),
      fields: z
        .array(z.string())
        .optional()
        .describe("Fields to return (defaults to compact summary fields)"),
      expand: z.array(z.string()).optional(),
      properties: z.array(z.string()).optional(),
      maxResults: z.number().int().min(1).max(100).optional(),
      nextPageToken: z.string().optional(),
      fieldsByKeys: z.boolean().optional(),
      reconcileIssues: z.array(z.number().int()).optional(),
    },
    (params, signal) =>
      jira.searchIssues({
        ...params,
        fields: params.fields ?? DEFAULT_LIST_FIELDS,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 4. List projects
  registerToonTool(
    server,
    "jira_list_projects",
    "List Jira projects using REST v3 project search.",
    {
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).max(100).optional(),
      orderBy: z.string().optional(),
      query: z.string().optional(),
      typeKey: z.string().optional(),
      categoryId: z.number().int().optional(),
      action: z.string().optional(),
    },
    (params, signal) =>
      jira.listProjects({
        ...params,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 5. Get transitions
  registerToonTool(
    server,
    "jira_get_transitions",
    "Get available workflow transitions for a Jira issue.",
    {
      issueIdOrKey: z.string().min(1),
      transitionId: z.string().optional(),
      includeUnavailableTransitions: z.boolean().optional(),
      skipRemoteOnlyCondition: z.boolean().optional(),
    },
    (params, signal) => jira.getTransitions({ ...params, signal }),
  );

  // 6. Get worklog
  registerToonTool(
    server,
    "jira_get_worklog",
    "Get worklogs for a Jira issue.",
    {
      issueIdOrKey: z.string().min(1),
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      startedAfter: z.number().int().optional(),
      startedBefore: z.number().int().optional(),
      expand: z.array(z.string()).optional(),
    },
    (params, signal) => jira.getWorklog({ ...params, signal }),
  );

  // 7. Get issue link types
  registerToonTool(
    server,
    "jira_get_issue_link_types",
    "Get available Jira issue link types.",
    {},
    (_params, signal) => jira.getIssueLinkTypes({ signal }),
  );

  // 8. Get project versions
  registerToonTool(
    server,
    "jira_get_project_versions",
    "Get versions/releases for a Jira project.",
    {
      projectIdOrKey: z.string().min(1),
      expand: z.string().optional(),
    },
    (params, signal) => jira.getProjectVersions({ ...params, signal }),
  );

  // 9. Get project issues
  registerToonTool(
    server,
    "jira_get_project_issues",
    "Search issues in a Jira project using enhanced JQL search. Defaults to compact issue fields.",
    {
      projectIdOrKey: z.string().min(1),
      fields: z.array(z.string()).optional(),
      maxResults: z.number().int().min(1).max(100).optional(),
      nextPageToken: z.string().optional(),
    },
    (params, signal) =>
      jira.getProjectIssues({
        ...params,
        fields: params.fields ?? DEFAULT_LIST_FIELDS,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 10. Search fields
  registerToonTool(
    server,
    "jira_search_fields",
    "Search Jira system and custom field definitions.",
    {
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      type: z.string().optional(),
      id: z.array(z.string()).optional(),
      query: z.string().optional(),
      orderBy: z.string().optional(),
      expand: z.array(z.string()).optional(),
    },
    (params, signal) =>
      jira.searchFields({
        ...params,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 11. Batch get changelogs
  registerToonTool(
    server,
    "jira_batch_get_changelogs",
    "Bulk fetch changelogs for Jira issues (/rest/api/3/changelog/bulkfetch).",
    {
      issueIdsOrKeys: z.array(z.string().min(1)).min(1),
      fieldIds: z.array(z.string()).optional(),
      maxResults: z.number().int().min(1).optional(),
      nextPageToken: z.string().optional(),
    },
    (params, signal) => jira.batchGetChangelogs({ ...params, signal }),
  );

  // 12. Get user profile
  registerToonTool(
    server,
    "jira_get_user_profile",
    "Get a Jira user profile by accountId, username, or key.",
    {
      accountId: z.string().optional(),
      username: z.string().optional(),
      key: z.string().optional(),
      expand: z.string().optional(),
    },
    (params, signal) => jira.getUserProfile({ ...params, signal }),
    { keepEmail: true },
  );

  // 13. Download attachments
  registerToonTool(
    server,
    "jira_download_attachments",
    "Download Jira issue attachments to a local directory.",
    {
      issueIdOrKey: z.string().optional(),
      attachmentIds: z.array(z.string()).optional(),
      outputDir: z.string().optional(),
    },
    (params, signal) => jira.downloadAttachments({ ...params, signal }),
  );

  // 14. Get agile boards
  registerToonTool(
    server,
    "jira_get_agile_boards",
    "List Jira Software Agile boards.",
    {
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      type: boardTypeSchema.optional(),
      name: z.string().optional(),
      projectKeyOrId: z.string().optional(),
      accountIdLocation: z.string().optional(),
      projectLocation: z.string().optional(),
      includePrivate: z.boolean().optional(),
      negateLocationFiltering: z.boolean().optional(),
      orderBy: z.string().optional(),
    },
    (params, signal) =>
      software.getAgileBoards({
        ...params,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 15. Get board issues
  registerToonTool(
    server,
    "jira_get_board_issues",
    "Get issues from a Jira Software board. Defaults to compact issue fields.",
    {
      boardId: z.number().int(),
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      jql: z.string().optional(),
      fields: z.array(z.string()).optional(),
      expand: z.array(z.string()).optional(),
    },
    (params, signal) =>
      software.getBoardIssues({
        ...params,
        fields: params.fields ?? DEFAULT_LIST_FIELDS,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 16. Get sprints from board
  registerToonTool(
    server,
    "jira_get_sprints_from_board",
    "Get sprints from a Jira Software board.",
    {
      boardId: z.number().int(),
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      state: z.array(sprintStateSchema).optional(),
    },
    (params, signal) =>
      software.getSprintsFromBoard({
        ...params,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 17. Get sprint issues
  registerToonTool(
    server,
    "jira_get_sprint_issues",
    "Get issues in a Jira Software sprint. Defaults to compact issue fields.",
    {
      sprintId: z.number().int(),
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      jql: z.string().optional(),
      fields: z.array(z.string()).optional(),
      expand: z.array(z.string()).optional(),
    },
    (params, signal) =>
      software.getSprintIssues({
        ...params,
        fields: params.fields ?? DEFAULT_LIST_FIELDS,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 18. Get backlog issues
  registerToonTool(
    server,
    "jira_get_backlog_issues",
    "Get backlog issues for a Jira Software board. Defaults to compact issue fields.",
    {
      boardId: z.number().int(),
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      jql: z.string().optional(),
      fields: z.array(z.string()).optional(),
      expand: z.array(z.string()).optional(),
    },
    (params, signal) =>
      software.getBacklogIssues({
        ...params,
        fields: params.fields ?? DEFAULT_LIST_FIELDS,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );

  // 19. Get epic issues
  registerToonTool(
    server,
    "jira_get_epic_issues",
    "Get issues assigned to a Jira Software epic. Defaults to compact issue fields.",
    {
      epicIdOrKey: z.string().min(1),
      startAt: z.number().int().min(0).optional(),
      maxResults: z.number().int().min(1).optional(),
      jql: z.string().optional(),
      fields: z.array(z.string()).optional(),
      expand: z.array(z.string()).optional(),
    },
    (params, signal) =>
      software.getEpicIssues({
        ...params,
        fields: params.fields ?? DEFAULT_LIST_FIELDS,
        maxResults: params.maxResults ?? DEFAULT_MAX_RESULTS,
        signal,
      }),
  );
}
