import { z } from "zod";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { listMySubmissions } from "@/modules/challenges/submissions.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

const query = z.object({ challengeId: z.uuid().optional() });

export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  const { challengeId } = readQuery(req, query);
  return json({ items: await listMySubmissions(user.userId, challengeId) });
});
