import { z } from "zod";
import { listPublicChallenges } from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery, stringParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

const query = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.uuid().optional(),
});

/** CHALL-09 — public challenges of a published festival. */
export const GET = withHandler<{ slug: string }>(async (req, { params }) => {
  const slug = stringParam(params.slug, "Festival");
  const q = readQuery(req, query);
  return json(await listPublicChallenges(slug, q.limit, q.cursor));
});
