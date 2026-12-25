export interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: AdfNode[];
}

export function isAdfDoc(value: unknown): value is AdfNode {
  return (
    isRecord(value) && value.type === "doc" && Array.isArray(value.content)
  );
}

export function adfToMarkdown(value: unknown): string {
  return normalizeWhitespace(renderNode(value, { listDepth: 0 }));
}

interface RenderCtx {
  listDepth: number;
}

function renderNode(value: unknown, ctx: RenderCtx): string {
  if (!isRecord(value)) return "";

  const type = typeof value.type === "string" ? value.type : "";
  const children = childContent(value);

  switch (type) {
    case "doc":
      return children.map((child) => renderNode(child, ctx)).join("\n");

    case "paragraph":
      return `${renderInlineChildren(children, ctx)}\n`;

    case "heading": {
      const level = attrs(value).level;
      const depth =
        typeof level === "number" ? Math.min(Math.max(level, 1), 6) : 2;
      return `\n${"#".repeat(depth)} ${renderInlineChildren(children, ctx).trim()}\n`;
    }

    case "text":
      return applyMarks(
        typeof value.text === "string" ? value.text : "",
        value.marks,
      );

    case "hardBreak":
      return "\n";

    case "rule":
      return "\n---\n";

    case "bulletList": {
      const lines = children.map((item) => renderListItem(item, "-", ctx));
      return `${ctx.listDepth === 0 ? "\n" : ""}${lines.join("")}${ctx.listDepth === 0 ? "\n" : ""}`;
    }

    case "orderedList": {
      const start =
        typeof attrs(value).order === "number"
          ? (attrs(value).order as number)
          : 1;
      const lines = children.map((item, idx) =>
        renderListItem(item, `${start + idx}.`, ctx),
      );
      return `${ctx.listDepth === 0 ? "\n" : ""}${lines.join("")}${ctx.listDepth === 0 ? "\n" : ""}`;
    }

    case "listItem":
      return renderListItem(value, "-", ctx);

    case "blockquote": {
      const inner = children
        .map((c) => renderNode(c, ctx))
        .join("")
        .trim();
      const quoted = inner
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
      return `\n${quoted}\n`;
    }

    case "codeBlock": {
      const lang =
        typeof attrs(value).language === "string" ? attrs(value).language : "";
      const code = children.map((c) => renderRawText(c)).join("");
      return `\n\`\`\`${lang}\n${code.trimEnd()}\n\`\`\`\n`;
    }

    case "panel": {
      const rawPanelType = attrs(value).panelType;
      const panelType =
        typeof rawPanelType === "string" ? rawPanelType.toUpperCase() : "";
      const inner = children
        .map((c) => renderNode(c, ctx))
        .join("")
        .trim();
      const prefix = panelType ? `[${panelType}] ` : "";
      return `\n> ${prefix}${inner.replace(/\n/g, "\n> ")}\n`;
    }

    case "table":
      return renderTable(children, ctx);

    case "inlineCard":
    case "blockCard":
    case "embedCard": {
      const url = attrs(value).url;
      return typeof url === "string"
        ? url
        : renderInlineChildren(children, ctx);
    }

    case "mention": {
      const text = attrs(value).text;
      if (typeof text === "string" && text) return text;
      const id = attrs(value).id;
      return typeof id === "string"
        ? `@${id}`
        : renderInlineChildren(children, ctx);
    }

    case "status": {
      const text = attrs(value).text;
      return typeof text === "string" && text ? `[${text}]` : "";
    }

    case "emoji": {
      const text = attrs(value).text ?? attrs(value).shortName;
      return typeof text === "string" ? text : "";
    }

    case "date": {
      const ts = attrs(value).timestamp;
      if (typeof ts === "string" || typeof ts === "number") {
        const ms = Number(ts);
        if (Number.isFinite(ms)) return new Date(ms).toISOString().slice(0, 10);
      }
      return "";
    }

    case "mediaSingle":
    case "mediaGroup": {
      const rendered = children
        .map((c) => renderNode(c, ctx))
        .filter(Boolean)
        .join("\n");
      return rendered ? `\n${rendered}\n` : "";
    }

    case "media": {
      const a = attrs(value);
      const alt =
        typeof a.alt === "string"
          ? a.alt
          : typeof a.id === "string"
            ? a.id
            : "attachment";
      return `[attachment: ${alt}]`;
    }

    case "expand":
    case "nestedExpand": {
      const title =
        typeof attrs(value).title === "string" ? attrs(value).title : "";
      const inner = children
        .map((c) => renderNode(c, ctx))
        .join("")
        .trim();
      return title ? `\n**${title}**\n${inner}\n` : `\n${inner}\n`;
    }

    default:
      return children.map((c) => renderNode(c, ctx)).join("");
  }
}

function renderListItem(item: unknown, bullet: string, ctx: RenderCtx): string {
  if (!isRecord(item)) return "";
  const indent = "  ".repeat(ctx.listDepth);
  const parts: string[] = [];
  for (const child of childContent(item)) {
    if (
      isRecord(child) &&
      (child.type === "bulletList" || child.type === "orderedList")
    ) {
      parts.push(
        renderNode(child, { listDepth: ctx.listDepth + 1 })
          .replace(/^\n/, "")
          .replace(/\n$/, ""),
      );
    } else {
      const text = renderNode(child, { listDepth: ctx.listDepth + 1 }).trim();
      if (text) parts.push(text);
    }
  }
  if (parts.length === 0) return "";
  const [first, ...rest] = parts;
  const continuation = rest.length
    ? `\n${rest.map((part) => (part.startsWith("  ") ? part : `${indent}  ${part}`)).join("\n")}`
    : "";
  return `${indent}${bullet} ${first}${continuation}\n`;
}

function renderTable(rows: unknown[], ctx: RenderCtx): string {
  const matrix: string[][] = [];
  let hasHeaderRow = false;

  for (const [rowIndex, row] of rows.entries()) {
    if (!isRecord(row) || row.type !== "tableRow") continue;
    const cells = childContent(row).filter(
      (cell): cell is Record<string, unknown> =>
        isRecord(cell) &&
        (cell.type === "tableHeader" || cell.type === "tableCell"),
    );
    if (rowIndex === 0 && cells.some((c) => c.type === "tableHeader")) {
      hasHeaderRow = true;
    }
    const renderedCells = cells.map((cell) =>
      childContent(cell)
        .map((c) => renderNode(c, ctx).trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\n+/g, " ")
        .replace(/\|/g, "\\|")
        .trim(),
    );
    if (renderedCells.length > 0) matrix.push(renderedCells);
  }

  if (matrix.length === 0) return "";
  const colCount = Math.max(...matrix.map((r) => r.length));
  const padded = matrix.map((r) => [
    ...r,
    ...Array(Math.max(0, colCount - r.length)).fill(""),
  ]);

  const lines: string[] = [];
  if (hasHeaderRow) {
    lines.push(`| ${padded[0].join(" | ")} |`);
    lines.push(`| ${Array(colCount).fill("---").join(" | ")} |`);
    for (const row of padded.slice(1)) {
      lines.push(`| ${row.join(" | ")} |`);
    }
  } else {
    lines.push(`| ${padded[0].join(" | ")} |`);
    lines.push(`| ${Array(colCount).fill("---").join(" | ")} |`);
    for (const row of padded.slice(1)) {
      lines.push(`| ${row.join(" | ")} |`);
    }
  }

  return `\n${lines.join("\n")}\n`;
}

function renderInlineChildren(children: unknown[], ctx: RenderCtx): string {
  return children.map((child) => renderNode(child, ctx)).join("");
}

function renderRawText(value: unknown): string {
  if (!isRecord(value)) return "";
  if (value.type === "text" && typeof value.text === "string")
    return value.text;
  if (value.type === "hardBreak") return "\n";
  return childContent(value).map(renderRawText).join("");
}

function applyMarks(text: string, marks: unknown): string {
  if (!text || !Array.isArray(marks) || marks.length === 0) return text;
  if (!text.trim()) return text;

  const leading = text.match(/^\s+/)?.[0] ?? "";
  const trailing = text.match(/\s+$/)?.[0] ?? "";
  let result = text.slice(leading.length, text.length - trailing.length);

  for (const mark of marks) {
    if (!isRecord(mark) || typeof mark.type !== "string") continue;
    switch (mark.type) {
      case "code":
        result = `\`${result}\``;
        break;
      case "strong":
        result = `**${result}**`;
        break;
      case "em":
        result = `*${result}*`;
        break;
      case "strike":
        result = `~~${result}~~`;
        break;
      case "link": {
        const href = attrs(mark).href;
        if (typeof href === "string" && href && href !== result) {
          result = `[${result}](${href})`;
        }
        break;
      }
    }
  }
  return `${leading}${result}${trailing}`;
}

function normalizeWhitespace(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function childContent(node: Record<string, unknown>): unknown[] {
  return Array.isArray(node.content) ? node.content : [];
}

function attrs(node: Record<string, unknown>): Record<string, unknown> {
  return isRecord(node.attrs) ? node.attrs : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
