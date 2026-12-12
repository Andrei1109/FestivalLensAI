/**
 * Calls Next.js route handlers in-process (no HTTP server) with real Supabase behind them.
 * Requires the local stack (`pnpm db:start`) and .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import type { Database } from "@/shared/database/database.types";
import { SEED_PASSWORD } from "@tests/fixtures/seed-ids";

if (existsSync(".env.local")) loadEnvFile(".env.local");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- route param shapes vary per handler
type Handler = (req: Request, ctx: { params: Promise<any> }) => Promise<Response>;

/** A per-run fake client IP keeps IP rate limits from leaking between test runs. */
export const TEST_IP = `10.${String(randomInt(255))}.${String(randomInt(255))}.${String(randomInt(1, 255))}`;

export interface CallOptions {
  body?: unknown;
  token?: string;
  guest?: string;
  params?: Record<string, string>;
  headers?: Record<string, string>;
}

export interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

export async function call<T = Record<string, unknown>>(
  handler: Handler,
  method: string,
  path: string,
  opts: CallOptions = {},
): Promise<ApiResult<T>> {
  const headers = new Headers({ "x-forwarded-for": TEST_IP, ...opts.headers });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  if (opts.guest) headers.set("x-guest-session", opts.guest);
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(opts.body);
  }
  const res = await handler(new Request(`http://localhost:3000/api/v1${path}`, { method, headers, body }), {
    params: Promise.resolve(opts.params ?? {}),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as T, headers: res.headers };
}

export function adminClient() {
  return createClient<Database>(process.env.SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function festivalIdBySlug(slug: string): Promise<string> {
  const { data, error } = await adminClient().from("festivals").select("id").eq("slug", slug).single();
  if (error) throw error;
  return data.id;
}

export async function accessToken(email: string, password = SEED_PASSWORD): Promise<string> {
  const c = createClient<Database>(process.env.SUPABASE_URL ?? "", process.env.SUPABASE_ANON_KEY ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session.access_token;
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now().toString(36)}${String(randomInt(1000))}@festivallens.test`;
}
