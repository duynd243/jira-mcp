export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function getString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function getNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function clean<T extends Record<string, unknown>>(
  obj: T,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

export type QueryValue =
  string | number | boolean | string[] | number[] | undefined;

export function httpOptions(
  query?: Record<string, QueryValue>,
  signal?: AbortSignal,
): { query?: Record<string, QueryValue>; signal?: AbortSignal } {
  const cleanedQuery = query
    ? (clean(query) as Record<string, QueryValue>)
    : undefined;
  return {
    ...(cleanedQuery && Object.keys(cleanedQuery).length > 0
      ? { query: cleanedQuery }
      : {}),
    ...(signal ? { signal } : {}),
  };
}
