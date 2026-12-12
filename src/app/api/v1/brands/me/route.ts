import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { listMyBrands } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** Brands the caller is an active member of, with their role. */
export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  return json({ items: await listMyBrands(user.userId) });
});
