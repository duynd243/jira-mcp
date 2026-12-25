import { encode } from "@toon-format/toon";
import { adfToMarkdown, isAdfDoc } from "./adf.js";

/**
 * Keys that add token bloat in Jira REST API payloads without helping agents.
 */
const NOISY_KEYS = new Set([
  "avatarUrls",
  "avatarURI",
  "iconUrl",
  "self",
  "expand",
  "entityId",
  "hierarchyLevel",
  "avatarId",
  "timeZone",
  "locale",
  "accountType",
  "properties",
  "simplified",
  "isPrivate",
  "style",
  "colorName",
]);

const COLLECTION_KEYS = new Set([
  "issues",
  "values",
  "comments",
  "transitions",
  "worklogs",
  "issueChangeLogs",
  "issueLinkTypes",
]);

export interface CompactOptions {
  /** Keep emailAddress and active flag when true (e.g. for jira_get_user_profile). Default false. */
  keepEmail?: boolean;
}

/**
 * Recursively strips noisy Jira metadata (avatarUrls, self links, iconUrl,
 * empty/null fields, empty custom fields) and converts embedded ADF documents
 * into compact Markdown text.
 */
export function compactJiraData(
  value: unknown,
  options: CompactOptions = {},
): unknown {
  if (value === null || value === undefined) return undefined;

  if (typeof value === "string") {
    return value.length > 0 ? value : undefined;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    const items = value
      .map((item) => compactJiraData(item, options))
      .filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }

  if (typeof value === "object") {
    // Convert ADF documents (descriptions, comments, worklog comments) to Markdown
    if (isAdfDoc(value)) {
      const md = adfToMarkdown(value);
      return md.length > 0 ? md : undefined;
    }

    const record = value as Record<string, unknown>;

    // Compact Jira statusCategory objects to just their name
    if (
      typeof record.key === "string" &&
      typeof record.name === "string" &&
      typeof record.colorName === "string" &&
      Object.keys(record).length <= 6
    ) {
      return record.name;
    }

    // Compact Jira status / issuetype / priority objects by dropping boilerplate description
    const isJiraEnumObject =
      typeof record.name === "string" &&
      typeof record.id === "string" &&
      ("statusCategory" in record ||
        "subtask" in record ||
        "iconUrl" in record);

    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      if (NOISY_KEYS.has(key)) continue;
      if (!options.keepEmail && (key === "emailAddress" || key === "active"))
        continue;
      if (isJiraEnumObject && (key === "description" || key === "subtask"))
        continue;

      if (COLLECTION_KEYS.has(key) && Array.isArray(val) && val.length === 0) {
        out[key] = [];
        continue;
      }

      const compacted = compactJiraData(val, options);
      if (compacted !== undefined) {
        out[key] = compacted;
      }
    }

    return Object.keys(out).length > 0 ? out : undefined;
  }

  return undefined;
}

/**
 * Compacts a Jira API response and encodes it as TOON (with JSON fallback).
 */
export function formatToonOutput(
  data: unknown,
  options: CompactOptions = {},
): string {
  const compacted = compactJiraData(data, options);
  if (compacted === undefined) {
    return Array.isArray(data) ? "[]" : "{}";
  }
  try {
    const encoded = encode(compacted);
    return encoded.length > 0 ? encoded : Array.isArray(data) ? "[]" : "{}";
  } catch {
    return JSON.stringify(compacted, null, 2);
  }
}
