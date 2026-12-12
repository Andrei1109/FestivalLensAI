import { z } from "zod";
import { MANAGERS } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import { listSponsorGallery } from "@/modules/challenges/submissions.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });

/** SUB-12 — approved photos whose authors consented to sponsor access (signed, EXIF-free). */
export const GET = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const { challengeId, challenge } = await challengeContext(req, params.challengeId, MANAGERS);
  const { limit } = readQuery(req, query);
  return json({ items: await listSponsorGallery(challenge.brand_id, challengeId, limit) });
});
