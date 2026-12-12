/** Mirrors supabase/seed.sql. Synthetic accounts for local development and tests only. */
export const SEED_PASSWORD = "FestivalLens-dev-2026";

export const SEED = {
  users: {
    superadmin: "00000000-0000-4000-a000-000000000001",
    organizerA: "00000000-0000-4000-a000-000000000002",
    organizerB: "00000000-0000-4000-a000-000000000003",
    artistA: "00000000-0000-4000-a000-000000000004",
    brandA: "00000000-0000-4000-a000-000000000005",
    fan: "00000000-0000-4000-a000-000000000006",
  },
  emails: {
    superadmin: "superadmin@festivallens.test",
    organizerA: "organizer.a@festivallens.test",
    organizerB: "organizer.b@festivallens.test",
    artistA: "artist.a@festivallens.test",
    brandA: "brand.a@festivallens.test",
    fan: "fan@festivallens.test",
  },
  festivals: { a: "festival-a", b: "festival-b" },
} as const;
