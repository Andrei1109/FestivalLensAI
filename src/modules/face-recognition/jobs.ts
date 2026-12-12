import { serviceDb } from "@/infrastructure/supabase/clients";
import { jobs, storage } from "@/infrastructure/services";
import { inngest } from "@/infrastructure/jobs/client";
import { derivativeRef } from "@/modules/photos/processing.service";
import { getEnv } from "@/shared/config/env";
import { must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";
import { embeddings, faceModel } from "./provider";
import { removeSelfie, runSearch } from "./search.service";

export const faceSearchJob = inngest.createFunction(
  {
    id: "face-search",
    retries: 3,
    concurrency: [{ key: "event.data.searchId", limit: 1 }, { limit: 4 }],
    triggers: [{ event: "face_search.process" }],
    onFailure: async ({ event }) => {
      const original = event.data as { event?: { data?: { searchId?: unknown } } };
      const id = original.event?.data?.searchId;
      if (typeof id !== "string") return;
      await serviceDb()
        .from("face_search_sessions")
        .update({ status: "FAILED", failure_reason: "FACE_SEARCH_UNAVAILABLE" })
        .eq("id", id)
        .eq("status", "PROCESSING");
    },
  },
  async ({ event, step }) => {
    const id: unknown = event.data.searchId;
    if (typeof id === "string") await step.run("match-selfie", () => runSearch(id));
  },
);

export const faceIndexJob = inngest.createFunction(
  {
    id: "face-index",
    retries: 2,
    concurrency: [{ key: "event.data.photoId", limit: 1 }, { limit: 2 }],
    triggers: [{ event: "photo.faces.index" }],
    onFailure: async ({ event }) => {
      const original = event.data as { event?: { data?: { photoId?: unknown } } };
      const id = original.event?.data?.photoId;
      if (typeof id !== "string") return;
      const { error } = await serviceDb()
        .from("photos")
        .update({ face_index_status: "FAILED" })
        .eq("id", id)
        .eq("face_index_status", "PENDING");
      if (error) throw errors.dependencyUnavailable("Could not record index failure.", error);
    },
  },
  async ({ event, step }) => {
    const id: unknown = event.data.photoId;
    if (typeof id !== "string" || !getEnv().FEATURE_FACE_SEARCH_ENABLED) return;
    await step.run("index-photo", async () => {
      await indexPhoto(id);
    });
  },
);

export const faceMaintenanceJob = inngest.createFunction(
  { id: "face-maintenance", retries: 2, concurrency: 1, triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    await step.run("expire-searches", async () => {
      const db = serviceDb();
      const now = new Date().toISOString();
      const expired = must(
        await db
          .from("face_search_sessions")
          .select("id, festival_id, selfie_deleted_at")
          .lt("expires_at", now)
          .not("status", "in", "(DELETED,EXPIRED)")
          .limit(100),
      );
      for (const session of expired) {
        await removeSelfie(session);
        const result = await db.from("face_search_results").delete().eq("search_id", session.id);
        if (result.error)
          throw errors.dependencyUnavailable("Could not delete expired matches.", result.error);
        const { error } = await db
          .from("face_search_sessions")
          .update({ status: "EXPIRED" })
          .eq("id", session.id)
          .neq("status", "DELETED");
        if (error) throw errors.dependencyUnavailable("Could not expire face search.", error);
      }
      const expiredUploads = must(
        await db
          .from("face_search_sessions")
          .select("id, festival_id, selfie_deleted_at")
          .lte("selfie_expires_at", now)
          .is("selfie_deleted_at", null)
          .order("selfie_expires_at")
          .limit(100),
      );
      for (const session of expiredUploads) {
        const { error } = await db
          .from("face_search_sessions")
          .update({ status: "FAILED", failure_reason: "SELFIE_EXPIRED" })
          .eq("id", session.id)
          .in("status", ["AWAITING_SELFIE", "PROCESSING"]);
        if (error) throw errors.dependencyUnavailable("Could not expire selfie upload.", error);
        await removeSelfie(session);
      }
      // A stale signed upload can recreate a deleted object until its provider TTL elapses.
      const uploadCutoff = new Date(Date.now() - 2 * 3_600_000).toISOString();
      const staleKeys = must(
        await db
          .from("face_search_sessions")
          .select("id, festival_id")
          .lt("selfie_expires_at", uploadCutoff)
          .not("selfie_storage_key", "is", null)
          .limit(100),
      );
      for (const session of staleKeys) {
        await removeSelfie({ ...session, selfie_deleted_at: null });
        const { error } = await db
          .from("face_search_sessions")
          .update({ selfie_storage_key: null })
          .eq("id", session.id);
        if (error) throw errors.dependencyUnavailable("Could not clear expired upload.", error);
      }
    });
    await step.run("cleanup-deleted-sessions", async () => {
      const db = serviceDb();
      const tasks = must(
        await db
          .from("selfie_cleanup_tasks")
          .select("search_id, festival_id")
          .lte("not_before", new Date().toISOString())
          .order("not_before")
          .limit(100),
      );
      for (const task of tasks) {
        await storage().deleteObjects([
          {
            area: "selfies-temp",
            festivalId: task.festival_id,
            key: `festivals/${task.festival_id}/searches/${task.search_id}/selfie`,
          },
        ]);
        const { error } = await db.from("selfie_cleanup_tasks").delete().eq("search_id", task.search_id);
        if (error) throw errors.dependencyUnavailable("Could not finish selfie cleanup.", error);
      }
    });
    if (!getEnv().FEATURE_FACE_SEARCH_ENABLED) return;
    await step.run("schedule-eligible-photos", async () => {
      const model = faceModel();
      const rows = must(
        await serviceDb().rpc("pending_face_photos", {
          p_provider: model.provider,
          p_model: model.version,
        }),
      );
      await jobs().enqueueMany(
        rows.map((row) => ({
          type: "photo.faces.index",
          payload: { photoId: row.id },
          festivalId: row.festival_id,
          correlationId: row.id,
          idempotencyKey: `${row.id}:${row.updated_at}:${Math.floor(Date.now() / 300_000)}`,
        })),
      );
    });
  },
);

export async function indexPhoto(id: string) {
  const db = serviceDb();
  const photo = await db
    .from("photos")
    .select("id, festival_id")
    .eq("id", id)
    .eq("face_search_eligible", true)
    .eq("moderation_status", "APPROVED")
    .eq("processing_status", "COMPLETED")
    .is("deleted_at", null)
    .maybeSingle();
  if (photo.error) throw errors.dependencyUnavailable("Could not load photo for indexing.", photo.error);
  if (!photo.data) return;
  const bytes = await storage().readObject(derivativeRef(photo.data.festival_id, id, "DISPLAY"), {
    maxBytes: 10 * 1024 * 1024,
  });
  const { vectors } = await embeddings(bytes);
  const model = faceModel();
  const { error } = await db.rpc("replace_photo_face_index", {
    p_photo: id,
    p_festival: photo.data.festival_id,
    p_provider: model.provider,
    p_model: model.version,
    p_vectors: vectors,
  });
  if (error) throw errors.dependencyUnavailable("Could not save face index.", error);
}
