import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { mapDbError, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";

/** ART-01/02 — artist profiles (separate from accounts) and festival assignments. */

export const createArtistSchema = z.object({
  name: z.string().trim().min(1).max(200),
  bio: z.string().max(5000).optional(),
});
export const updateArtistSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    bio: z.string().max(5000).nullable(),
    status: z.enum(["ACTIVE", "REVOKED"]),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "At least one field is required." });

export async function listFestivalArtists(festivalId: string) {
  const rows = must(
    await serviceDb()
      .from("festival_artists")
      .select("artist_id, status, created_at, artists(name, bio)")
      .eq("festival_id", festivalId)
      .order("created_at"),
  );
  const ids = rows.map((r) => r.artist_id);
  const linked =
    ids.length > 0
      ? must(
          await serviceDb()
            .from("artist_accounts")
            .select("artist_id")
            .in("artist_id", ids)
            .eq("status", "ACTIVE"),
        )
      : [];
  const hasAccount = new Set(linked.map((l) => l.artist_id));
  return rows.map((r) => ({
    artistId: r.artist_id,
    name: r.artists.name,
    bio: r.artists.bio,
    status: r.status,
    hasLinkedAccount: hasAccount.has(r.artist_id),
    assignedAt: r.created_at,
  }));
}

async function getFestivalArtist(festivalId: string, artistId: string) {
  const artist = (await listFestivalArtists(festivalId)).find((a) => a.artistId === artistId);
  if (!artist) throw errors.notFound("Artist");
  return artist;
}

export async function createFestivalArtist(
  accessToken: string,
  festivalId: string,
  input: z.infer<typeof createArtistSchema>,
) {
  const { data, error } = await userDb(accessToken).rpc("create_festival_artist", {
    p_festival_id: festivalId,
    p_name: input.name,
    p_bio: input.bio,
  });
  if (error) throw mapDbError(error, "Artist");
  return getFestivalArtist(festivalId, data);
}

export async function updateFestivalArtist(
  accessToken: string,
  festivalId: string,
  artistId: string,
  input: z.infer<typeof updateArtistSchema>,
) {
  const db = userDb(accessToken);
  await getFestivalArtist(festivalId, artistId);
  if (input.name !== undefined || input.bio !== undefined) {
    const { error } = await db
      .from("artists")
      .update({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      })
      .eq("id", artistId);
    if (error) throw mapDbError(error, "Artist");
  }
  if (input.status !== undefined) {
    const { error } = await db
      .from("festival_artists")
      .update({ status: input.status })
      .eq("festival_id", festivalId)
      .eq("artist_id", artistId);
    if (error) throw mapDbError(error, "Artist");
  }
  return getFestivalArtist(festivalId, artistId);
}
