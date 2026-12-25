import { JiraHttpClient } from "./http.js";
import { httpOptions, type QueryValue } from "./helpers.js";

export interface JiraSoftwareHttp {
  get<T>(
    path: string,
    options?: { query?: Record<string, QueryValue>; signal?: AbortSignal },
  ): Promise<T>;
}

export class JiraSoftwareClient {
  constructor(private readonly http: JiraSoftwareHttp = new JiraHttpClient()) {}

  async getAgileBoards(
    params: {
      startAt?: number;
      maxResults?: number;
      type?: "scrum" | "kanban" | "simple";
      name?: string;
      projectKeyOrId?: string;
      accountIdLocation?: string;
      projectLocation?: string;
      includePrivate?: boolean;
      negateLocationFiltering?: boolean;
      orderBy?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const { signal, ...query } = params;
    return this.http.get("/rest/agile/1.0/board", httpOptions(query, signal));
  }

  async getBoardIssues(params: {
    boardId: number;
    startAt?: number;
    maxResults?: number;
    jql?: string;
    fields?: string[];
    expand?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { boardId, signal, ...query } = params;
    return this.http.get(
      `/rest/agile/1.0/board/${boardId}/issue`,
      httpOptions(query, signal),
    );
  }

  async getSprintsFromBoard(params: {
    boardId: number;
    startAt?: number;
    maxResults?: number;
    state?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { boardId, signal, ...query } = params;
    return this.http.get(
      `/rest/agile/1.0/board/${boardId}/sprint`,
      httpOptions(query, signal),
    );
  }

  async getSprintIssues(params: {
    sprintId: number;
    startAt?: number;
    maxResults?: number;
    jql?: string;
    fields?: string[];
    expand?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { sprintId, signal, ...query } = params;
    return this.http.get(
      `/rest/agile/1.0/sprint/${sprintId}/issue`,
      httpOptions(query, signal),
    );
  }

  async getBacklogIssues(params: {
    boardId: number;
    startAt?: number;
    maxResults?: number;
    jql?: string;
    fields?: string[];
    expand?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { boardId, signal, ...query } = params;
    return this.http.get(
      `/rest/agile/1.0/board/${boardId}/backlog`,
      httpOptions(query, signal),
    );
  }

  async getEpicIssues(params: {
    epicIdOrKey: string;
    startAt?: number;
    maxResults?: number;
    jql?: string;
    fields?: string[];
    expand?: string[];
    signal?: AbortSignal;
  }): Promise<unknown> {
    const { epicIdOrKey, signal, ...query } = params;
    return this.http.get(
      `/rest/agile/1.0/epic/${encodeURIComponent(epicIdOrKey)}/issue`,
      httpOptions(query, signal),
    );
  }
}
