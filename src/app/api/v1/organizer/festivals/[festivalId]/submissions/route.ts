import { z } from "zod";
import { organizerContext } from "@/modules/auth/route-context";
import { listFestivalSubmissions } from "@/modules/challenges/submissions.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

const query = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "MANUAL_REVIEW"]).default("MANUAL_REVIEW"),
  challengeId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** SUB-11 — review queue (oldest first). */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  const q = readQuery(req, query);
  return json({
    items: await listFestivalSubmissions(festivalId, {
      status: q.status,
      limit: q.limit,
      ...(q.challengeId ? { challengeId: q.challengeId } : {}),
    }),
  });
});
