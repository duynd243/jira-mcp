import { mkdir, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

import { JiraHttpClient } from "./http.js";
import {
  asArray,
  asRecord,
  clean,
  getNumber,
  getString,
  httpOptions,
  type QueryValue,
} from "./helpers.js";

export interface JiraHttp {
  get<T>(
    path: string,
    options?: { query?: Record<string, QueryValue>; signal?: AbortSignal },
  ): Promise<T>;
  post<T>(
    path: string,
    body?: unknown,
    options?: { query?: Record<string, QueryValue>; signal?: AbortSignal },
  ): Promise<T>;
  getBuffer(
    path: string,
    options?: { signal?: AbortSignal },
  ): Promise<ArrayBuffer>;
  readonly baseUrl?: string;
}

export interface DownloadedAttachment {
  id: string;
  originalFilename: string;
  filename: string;
  outputPath: string;
  mimeType?: string;
  size?: number;
}

export interface AttachmentDownloadResult {
  outputDir: string;
  attachments: DownloadedAttachment[];
}

const DEFAULT_ATTACHMENT_OUTPUT_DIR = join(tmpdir(), "jira-mcp-attachments");

export class JiraPlatformClient {
  constructor(private readonly http: JiraHttp = new JiraHttpClient()) {}

  get baseUrl(): string {
    return this.http.baseUrl ?? "";
  }

  async listProjects(
    params: {
      startAt?: number;
      maxResults?: number;
      orderBy?: string;
      query?: string;
      typeKey?: string;
      categoryId?: number;
      action?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const { signal, ...query } = params;
    return this.http.get(
      "/rest/api/3/project/search",
      httpOptions(query, signal),
    );
  }

  async searchIssues(params: {
    jql: string;
    fields?: string[];
    expand?: string[];
    properties?: string[];
    maxResults?: number;
    nextPageToken?: string;
    fieldsByKeys?: boolean;
    reconcileIssues?: number[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { signal, ...body } = params;
    return this.http.post("/rest/api/3/search/jql", clean(body), { signal });
  }

  async getIssue(params: {
    issueIdOrKey: string;
    fields?: string[];
    expand?: string[];
    properties?: string[];
    fieldsByKeys?: boolean;
    updateHistory?: boolean;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { issueIdOrKey, signal, ...query } = params;
    return this.http.get(
      `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}`,
      httpOptions(query, signal),
    );
  }

  async getTransitions(params: {
    issueIdOrKey: string;
    transitionId?: string;
    includeUnavailableTransitions?: boolean;
    skipRemoteOnlyCondition?: boolean;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { issueIdOrKey, signal, ...query } = params;
    return this.http.get(
      `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}/transitions`,
      httpOptions(query, signal),
    );
  }

  async getComments(params: {
    issueIdOrKey: string;
    startAt?: number;
    maxResults?: number;
    orderBy?: string;
    expand?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { issueIdOrKey, signal, ...query } = params;
    return this.http.get(
      `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}/comment`,
      httpOptions(query, signal),
    );
  }

  async getWorklog(params: {
    issueIdOrKey: string;
    startAt?: number;
    maxResults?: number;
    startedAfter?: number;
    startedBefore?: number;
    expand?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { issueIdOrKey, signal, ...query } = params;
    return this.http.get(
      `/rest/api/3/issue/${encodeURIComponent(issueIdOrKey)}/worklog`,
      httpOptions(query, signal),
    );
  }

  async getIssueLinkTypes(
    params: { signal?: AbortSignal } = {},
  ): Promise<unknown> {
    return this.http.get("/rest/api/3/issueLinkType", {
      signal: params.signal,
    });
  }

  async getProjectVersions(params: {
    projectIdOrKey: string;
    expand?: string;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { projectIdOrKey, signal, ...query } = params;
    return this.http.get(
      `/rest/api/3/project/${encodeURIComponent(projectIdOrKey)}/versions`,
      httpOptions(query, signal),
    );
  }

  async getProjectIssues(params: {
    projectIdOrKey: string;
    fields?: string[];
    maxResults?: number;
    nextPageToken?: string;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { projectIdOrKey, signal, ...rest } = params;
    return this.searchIssues({
      jql: `project = "${projectIdOrKey.replace(/"/g, '\\"')}" ORDER BY updated DESC`,
      ...rest,
      signal,
    });
  }

  async searchFields(
    params: {
      startAt?: number;
      maxResults?: number;
      type?: string;
      id?: string[];
      query?: string;
      orderBy?: string;
      expand?: string[];
      signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const { signal, ...query } = params;
    return this.http.get(
      "/rest/api/3/field/search",
      httpOptions(query, signal),
    );
  }

  async getUserProfile(params: {
    accountId?: string;
    username?: string;
    key?: string;
    expand?: string;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { signal, ...query } = params;
    return this.http.get("/rest/api/3/user", httpOptions(query, signal));
  }

  async batchGetChangelogs(params: {
    issueIdsOrKeys: string[];
    fieldIds?: string[];
    maxResults?: number;
    nextPageToken?: string;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { signal, ...body } = params;
    return this.http.post("/rest/api/3/changelog/bulkfetch", clean(body), {
      signal,
    });
  }

  async downloadAttachments(params: {
    issueIdOrKey?: string;
    attachmentIds?: string[];
    outputDir?: string;
    signal?: AbortSignal;
  }): Promise<AttachmentDownloadResult> {
    const attachments = await this.resolveAttachments(params);
    const outputDir = resolve(
      params.outputDir ?? DEFAULT_ATTACHMENT_OUTPUT_DIR,
    );
    await mkdir(outputDir, { recursive: true });

    const usedNames = new Set<string>();
    const downloaded: DownloadedAttachment[] = [];

    for (const attachment of attachments) {
      const id = getString(attachment.id);
      if (!id) continue;
      const originalFilename =
        getString(attachment.filename) || `attachment-${id}`;
      const filename = uniqueFilename(
        sanitizeFilename(originalFilename),
        usedNames,
      );
      const outputPath = resolve(join(outputDir, filename));
      if (!outputPath.startsWith(`${outputDir}/`) && outputPath !== outputDir) {
        throw new Error(
          `Refusing to write attachment outside output directory: ${originalFilename}`,
        );
      }
      const bytes = Buffer.from(
        await this.http.getBuffer(
          `/rest/api/3/attachment/content/${encodeURIComponent(id)}`,
          {
            signal: params.signal,
          },
        ),
      );
      await writeFile(outputPath, bytes);
      downloaded.push({
        id,
        originalFilename,
        filename,
        outputPath,
        mimeType: getString(attachment.mimeType) || undefined,
        size: getNumber(attachment.size),
      });
    }

    return { outputDir, attachments: downloaded };
  }

  private async resolveAttachments(params: {
    issueIdOrKey?: string;
    attachmentIds?: string[];
    signal?: AbortSignal;
  }): Promise<Array<Record<string, unknown>>> {
    const byId = new Map<string, Record<string, unknown>>();

    if (params.issueIdOrKey) {
      const issue = asRecord(
        await this.getIssue({
          issueIdOrKey: params.issueIdOrKey,
          fields: ["attachment"],
          signal: params.signal,
        }),
      );
      const attachments = asArray(asRecord(issue.fields).attachment);
      for (const item of attachments.map(asRecord)) {
        const id = getString(item.id);
        if (id) byId.set(id, item);
      }
    }

    if (params.attachmentIds?.length) {
      if (params.issueIdOrKey) {
        const allowed = new Set(params.attachmentIds);
        return [...byId.values()].filter((item) =>
          allowed.has(getString(item.id)),
        );
      }
      for (const id of params.attachmentIds) {
        if (byId.has(id)) continue;
        const meta = asRecord(
          await this.http.get(
            `/rest/api/3/attachment/${encodeURIComponent(id)}`,
            {
              signal: params.signal,
            },
          ),
        );
        byId.set(id, { id, ...meta });
      }
    }

    return [...byId.values()];
  }
}

function sanitizeFilename(name: string): string {
  const base = name.replace(/[/\\]/g, "_").replace(/^\.+/, "").trim();
  return base || "attachment";
}

function uniqueFilename(filename: string, used: Set<string>): string {
  if (!used.has(filename)) {
    used.add(filename);
    return filename;
  }
  const ext = extname(filename);
  const stem = ext ? filename.slice(0, -ext.length) : filename;
  let counter = 2;
  while (used.has(`${stem}-${counter}${ext}`)) counter += 1;
  const candidate = `${stem}-${counter}${ext}`;
  used.add(candidate);
  return candidate;
}
