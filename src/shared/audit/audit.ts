import { serviceDb } from "@/infrastructure/supabase/clients";
import type { Json } from "@/shared/database/database.types";
import { logger } from "@/shared/logging/logger";

/**
 * QA-08 — Append-only audit trail. Never pass tokens, signed URLs, emails,
 * embeddings or image data in metadata (≤ 4 KB, enforced by the database).
 * Audit failures are logged but do not fail the business operation that already committed.
 */
export interface AuditEntry {
  actorType?: "user" | "guest" | "system" | "operator";
  actorUserId?: string | null;
  festivalId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  correlationId?: string | null;
  metadata?: Record<string, Json>;
}

export async function writeAudit(entry: AuditEntry): Promise<void> {
  const { error } = await serviceDb()
    .from("audit_logs")
    .insert({
      actor_type: entry.actorType ?? (entry.actorUserId ? "user" : "system"),
      actor_user_id: entry.actorUserId ?? null,
      festival_id: entry.festivalId ?? null,
      action: entry.action,
      resource_type: entry.resourceType,
      resource_id: entry.resourceId ?? null,
      correlation_id: entry.correlationId ?? null,
      metadata: entry.metadata ?? {},
    });
  if (error) logger.error({ code: error.code, action: entry.action }, "audit write failed");
}
