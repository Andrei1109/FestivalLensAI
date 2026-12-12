import { z } from "zod";
import { AppError } from "@/shared/errors/app-error";

export const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().max(200).optional(),
});

export interface Cursor {
  /** Sort key (ISO timestamp). */
  t: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeCursor(value: string | undefined): Cursor | undefined {
  if (!value) return undefined;
  try {
    const parsed = z
      .object({ t: z.iso.datetime({ offset: true }), id: z.uuid() })
      .parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed;
  } catch {
    throw new AppError("BAD_REQUEST", "Invalid cursor.");
  }
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Builds a page from `limit + 1` rows ordered by (sortKey desc, id desc).
 * Callers must query with `limit + 1` to detect the next page.
 */
export function toPage<R, T>(rows: R[], limit: number, map: (row: R) => T, key: (row: R) => Cursor): Page<T> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(map),
    nextCursor: hasMore && last ? encodeCursor(key(last)) : null,
  };
}

/** PostgREST `or` filter implementing keyset pagination for (col desc, id desc). */
export function keysetFilter(column: string, cursor: Cursor | undefined): string | undefined {
  if (!cursor) return undefined;
  return `${column}.lt.${cursor.t},and(${column}.eq.${cursor.t},id.lt.${cursor.id})`;
}
