/**
 * Integration: real Supabase Auth sign-in + PostgREST requests under RLS.
 * Requires the local stack (`pnpm db:start`) and seed data. Reads keys from .env.local.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/shared/database/database.types";
import { SEED, SEED_PASSWORD } from "@tests/fixtures/seed-ids";

if (existsSync(".env.local")) loadEnvFile(".env.local");

const url = process.env.SUPABASE_URL ?? "";
const anonKey = process.env.SUPABASE_ANON_KEY ?? "";

function client(): SupabaseClient<Database> {
  return createClient<Database>(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function signedIn(email: string): Promise<SupabaseClient<Database>> {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw error;
  return c;
}

describe("Supabase Auth + RLS (local stack)", () => {
  beforeAll(() => {
    if (!url || !anonKey)
      throw new Error("SUPABASE_URL / SUPABASE_ANON_KEY missing: run pnpm db:start and create .env.local");
  });

  it("rejects a wrong password", async () => {
    const { error } = await client().auth.signInWithPassword({
      email: SEED.emails.organizerA,
      password: "wrong-password-1",
    });
    expect(error).not.toBeNull();
  });

  it("anon cannot list festivals but can read a published one through the public function", async () => {
    const anon = client();
    const { data, error } = await anon.from("festivals").select("id");
    // No table grant for anon → PostgREST permission error.
    expect(data).toBeNull();
    expect(error?.code).toBe("42501");
    const pub = await anon.rpc("get_public_festival", { p_slug: "festival-a" });
    expect(pub.data).toHaveLength(1);
    expect(Object.keys(pub.data?.[0] ?? {}).sort()).toEqual(
      ["description", "ends_at", "id", "name", "slug", "starts_at", "status", "timezone"].sort(),
    );
    const draft = await anon.rpc("get_public_festival", { p_slug: "festival-b" });
    expect(draft.data).toHaveLength(0);
  });

  it("organizer A sees festival A and never festival B", async () => {
    // Other integration suites may add festivals where organizer A is a member.
    const orgA = await signedIn(SEED.emails.organizerA);
    const { data, error } = await orgA.from("festivals").select("slug");
    expect(error).toBeNull();
    const slugs = data?.map((f) => f.slug) ?? [];
    expect(slugs).toContain("festival-a");
    expect(slugs).not.toContain("festival-b");
  });

  it("organizer B cannot see or modify festival A by id", async () => {
    const orgA = await signedIn(SEED.emails.organizerA);
    const festA = (await orgA.from("festivals").select("id, name").eq("slug", "festival-a").single()).data;
    expect(festA).not.toBeNull();
    const orgB = await signedIn(SEED.emails.organizerB);
    const read = await orgB
      .from("festivals")
      .select("id")
      .eq("id", festA?.id ?? "");
    expect(read.data).toEqual([]);
    const upd = await orgB
      .from("festivals")
      .update({ name: "hijack" })
      .eq("id", festA?.id ?? "")
      .select("id");
    expect(upd.data ?? []).toEqual([]);
    const after = await orgA
      .from("festivals")
      .select("name")
      .eq("id", festA?.id ?? "")
      .single();
    expect(after.data?.name).toBe(festA?.name);
  });

  it("a user cannot escalate to platform admin through the API", async () => {
    const fan = await signedIn(SEED.emails.fan);
    const res = await fan
      .from("profiles")
      .update({ is_platform_admin: true })
      .eq("id", SEED.users.fan)
      .select("id");
    expect(res.error?.code).toBe("42501");
  });

  it("a non-admin cannot create festivals via RPC", async () => {
    const orgA = await signedIn(SEED.emails.organizerA);
    const res = await orgA.rpc("admin_create_festival", {
      p_name: "Nope",
      p_slug: "nope-fest",
      p_timezone: "UTC",
      p_starts_at: "2027-01-01T00:00:00Z",
      p_ends_at: "2027-01-02T00:00:00Z",
      p_organizer_user_id: SEED.users.organizerA,
    });
    expect(res.error?.code).toBe("42501");
  });
});
