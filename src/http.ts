import { JiraAuth, type JiraAuthLike } from "./auth.js";
import type { QueryValue } from "./helpers.js";

export interface RequestOptions {
  method?: "GET" | "POST";
  query?: Record<string, QueryValue>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const MAX_ERROR_BODY_LENGTH = 500;

export class AtlassianApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly statusText: string,
    readonly method: string,
    readonly path: string,
    readonly responseBody: string,
  ) {
    super(responseBody ? `${message}: ${responseBody}` : message);
    this.name = "AtlassianApiError";
  }
}

/**
 * Read-only HTTP client for Jira Cloud REST APIs.
 * Only permits GET and read-only POST endpoints (e.g., /search/jql, /changelog/bulkfetch).
 */
export class JiraHttpClient {
  constructor(
    private readonly auth: JiraAuthLike = new JiraAuth(),
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  get baseUrl(): string {
    return this.auth.getConfig().baseUrl;
  }

  async get<T>(
    pathOrUrl: string,
    options: Omit<RequestOptions, "method" | "body"> = {},
  ): Promise<T> {
    return this.request<T>(pathOrUrl, { ...options, method: "GET" });
  }

  async post<T>(
    pathOrUrl: string,
    body?: unknown,
    options: Omit<RequestOptions, "method" | "body"> = {},
  ): Promise<T> {
    return this.request<T>(pathOrUrl, { ...options, method: "POST", body });
  }

  async getBuffer(
    pathOrUrl: string,
    options: Omit<RequestOptions, "method" | "body"> = {},
  ): Promise<ArrayBuffer> {
    const response = await this.raw(pathOrUrl, { ...options, method: "GET" });
    return response.arrayBuffer();
  }

  async request<T>(pathOrUrl: string, options: RequestOptions): Promise<T> {
    const response = await this.raw(pathOrUrl, options);
    if (response.status === 204) return undefined as T;

    const text = await response.text();
    if (!text.trim()) return undefined as T;

    const contentType = response.headers.get("content-type") ?? "";
    return (
      contentType.includes("application/json") ? JSON.parse(text) : text
    ) as T;
  }

  private async raw(
    pathOrUrl: string,
    options: RequestOptions,
  ): Promise<Response> {
    const method = options.method ?? "GET";
    const url = this.resolveUrl(pathOrUrl, options.query);
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: this.auth.getAuthHeader(),
      ...options.headers,
    };

    const init: RequestInit = {
      method,
      headers,
      signal: options.signal,
    };

    if (options.body !== undefined) {
      headers["Content-Type"] ??= "application/json";
      init.body =
        typeof options.body === "string"
          ? options.body
          : JSON.stringify(options.body);
    }

    const response = await this.fetchImpl(url, init);
    if (!response.ok) {
      const responseText = trimErrorBody(await response.text().catch(() => ""));
      throw new AtlassianApiError(
        `Jira API error ${response.status} ${response.statusText} for ${method} ${pathOrUrl}`,
        response.status,
        response.statusText,
        method,
        pathOrUrl,
        responseText,
      );
    }

    return response;
  }

  private resolveUrl(
    pathOrUrl: string,
    query?: Record<string, QueryValue>,
  ): string {
    const url = /^https?:\/\//i.test(pathOrUrl)
      ? new URL(pathOrUrl)
      : new URL(
          `${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`,
          this.baseUrl,
        );

    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) url.searchParams.append(key, String(item));
        continue;
      }
      url.searchParams.set(key, String(value));
    }

    return url.toString();
  }
}

function trimErrorBody(value: string): string {
  if (value.length <= MAX_ERROR_BODY_LENGTH) return value;
  return `${value.slice(0, MAX_ERROR_BODY_LENGTH)}...`;
}
