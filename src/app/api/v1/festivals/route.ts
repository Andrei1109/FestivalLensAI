import { createFestival, createFestivalSchema, listMyFestivals } from "@/modules/festivals/festivals.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { errors } from "@/shared/errors/app-error";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  return json({ items: await listMyFestivals(user.userId, user.isPlatformAdmin) });
});

/** ADR-002: platform administrators only. */
export const POST = withHandler(async (req, { correlationId }) => {
  const user = requireUser(await resolveRequestAuth(req));
  if (!user.isPlatformAdmin) throw errors.forbidden("Only platform administrators can create festivals.");
  const input = await readJson(req, createFestivalSchema);
  return json(await createFestival(user.accessToken, input, correlationId), { status: 201 });
});
