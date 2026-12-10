export interface JiraConfig {
  baseUrl: string;
  authHeader: string;
}

export interface JiraAuthLike {
  getConfig(): JiraConfig;
  getAuthHeader(): string;
}

export function normalizeBaseUrl(baseUrlOrDomain: string): string {
  const trimmed = baseUrlOrDomain.trim().replace(/\/+$/, "");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Resolves Jira Cloud credentials from environment variables.
 *
 * Supports both mcp-atlassian conventions (JIRA_URL, JIRA_USERNAME,
 * JIRA_API_TOKEN, JIRA_BASE_URL, JIRA_EMAIL, JIRA_BASIC_AUTH_TOKEN) and
 * @pi-stef/atlassian conventions (ATLASSIAN_BASE_URL, ATLASSIAN_DOMAIN,
 * ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN).
 *
 * Never includes credential values in error messages.
 */
export class JiraAuth implements JiraAuthLike {
  private cached: JiraConfig | null = null;

  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  getConfig(): JiraConfig {
    if (this.cached) return this.cached;

    const rawUrl =
      this.env.JIRA_URL ??
      this.env.JIRA_BASE_URL ??
      this.env.ATLASSIAN_BASE_URL ??
      this.env.ATLASSIAN_DOMAIN;

    if (!rawUrl || !rawUrl.trim()) {
      throw new Error(
        "Missing Jira base URL. Set one of: JIRA_URL, JIRA_BASE_URL, ATLASSIAN_BASE_URL, or ATLASSIAN_DOMAIN.",
      );
    }

    const baseUrl = normalizeBaseUrl(rawUrl);
    try {
      new URL(baseUrl);
    } catch {
      throw new Error("Invalid Jira base URL in environment configuration.");
    }

    const email =
      this.env.JIRA_USERNAME ??
      this.env.JIRA_EMAIL ??
      this.env.ATLASSIAN_EMAIL;
    const apiToken =
      this.env.JIRA_API_TOKEN ??
      this.env.ATLASSIAN_API_TOKEN;
    const basicToken = this.env.JIRA_BASIC_AUTH_TOKEN;

    let authHeader: string;
    if (email?.trim() && apiToken?.trim()) {
      authHeader = `Basic ${Buffer.from(`${email.trim()}:${apiToken.trim()}`).toString("base64")}`;
    } else if (basicToken?.trim()) {
      const trimmed = basicToken.trim();
      authHeader = /^Basic\s+/i.test(trimmed) ? trimmed : `Basic ${trimmed}`;
    } else {
      throw new Error(
        "Missing Jira credentials. Set (JIRA_USERNAME or JIRA_EMAIL or ATLASSIAN_EMAIL) + (JIRA_API_TOKEN or ATLASSIAN_API_TOKEN), or JIRA_BASIC_AUTH_TOKEN.",
      );
    }

    this.cached = { baseUrl, authHeader };
    return this.cached;
  }

  getAuthHeader(): string {
    return this.getConfig().authHeader;
  }
}
