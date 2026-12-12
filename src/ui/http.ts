import { z } from "zod";

const problem = z.object({ detail: z.string().optional(), code: z.string().optional() });

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
  guest?: string,
): Promise<T> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Invalid API path.");
  const headers = new Headers(init.headers);
  if (init.body) headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);
  else if (guest) headers.set("x-guest-session", guest);
  const result = await fetch(`/api/v1${path}`, { ...init, headers, cache: "no-store" });
  if (!result.ok) {
    const parsed = problem.safeParse(await result.json().catch(() => null));
    const message =
      result.status === 401
        ? "Your session expired. Log in again."
        : result.status === 404
          ? "Resource unavailable."
          : (parsed.data?.detail ?? "Unable to process this request.");
    throw new ApiError(message, result.status, parsed.data?.code);
  }
  if (result.status === 204) return undefined as T;
  if (result.headers.get("content-type")?.includes("image/")) return (await result.blob()) as T;
  return (await result.json()) as T;
}

export function mutation(method: string, body?: unknown, key?: string): RequestInit {
  return {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: key ? { "idempotency-key": key } : undefined,
  };
}

export interface PageData<T> {
  items: T[];
  nextCursor?: string | null;
}
export function cursor(path: string, value: string | null) {
  return value ? `${path}${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(value)}` : path;
}

export function safeReturn(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/account";
  return value;
}

export interface SignedUpload {
  url: string;
  method?: string;
  headers?: Record<string, string>;
}
export async function transfer(upload: SignedUpload, file: File) {
  const result = await fetch(upload.url, {
    method: upload.method ?? "PUT",
    headers: upload.headers,
    body: file,
    signal: AbortSignal.timeout(180000),
    referrerPolicy: "no-referrer",
    credentials: "omit",
  });
  if (!result.ok) throw new ApiError("File transfer failed.", result.status);
}

export function formText(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}
