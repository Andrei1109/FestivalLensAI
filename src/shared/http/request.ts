import { z, type ZodType } from "zod";
import { AppError, errors } from "@/shared/errors/app-error";
import { zodIssuesToFieldIssues } from "@/shared/errors/problem-details";

const MAX_JSON_BYTES = 64 * 1024;

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_JSON_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Request body is too large.");
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Request body is too large.");
  let raw: unknown = {};
  if (text.trim().length > 0) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new AppError("BAD_REQUEST", "Request body must be valid JSON.");
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw errors.validation(zodIssuesToFieldIssues(parsed.error));
  return parsed.data;
}

export function readQuery<T>(req: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw errors.validation(zodIssuesToFieldIssues(parsed.error));
  return parsed.data;
}

const uuidSchema = z.uuid();

/** Route parameters that must be UUIDs. Malformed ids are reported as not found. */
export function uuidParam(value: string | string[] | undefined, resource = "Resource"): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) throw errors.notFound(resource);
  return parsed.data;
}

export function stringParam(value: string | string[] | undefined, resource = "Resource"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) throw errors.notFound(resource);
  return value;
}

/** Validated `Idempotency-Key` header (8–128 safe chars). */
export function idempotencyKey(req: Request, required = true): string | undefined {
  const value = req.headers.get("idempotency-key");
  if (!value) {
    if (required) {
      throw errors.validation([{ path: "Idempotency-Key", message: "Header is required." }]);
    }
    return undefined;
  }
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(value)) {
    throw errors.validation([
      { path: "Idempotency-Key", message: "Must be 8-128 characters [A-Za-z0-9._:-]." },
    ]);
  }
  return value;
}

/** Hashed client IP used ONLY as a rate-limit bucket component, never as identity. */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded ?? req.headers.get("x-real-ip") ?? "unknown";
}
