import { z } from "zod";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { jobs } from "@/infrastructure/services";
import { errors } from "@/shared/errors/app-error";

export const discoveryInput = z.object({
  eligible: z.boolean(),
  publicMatching: z.boolean().default(false),
  allowDownload: z.boolean().default(false),
  rightsConfirmed: z.literal(true),
  audience: z
    .array(z.string().regex(/^(user|guest):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/))
    .max(100),
});

export async function setDiscovery(
  festivalId: string,
  photoId: string,
  actor: string,
  input: z.infer<typeof discoveryInput>,
  correlationId: string,
) {
  const args = {
    p_festival: festivalId,
    p_photo: photoId,
    p_actor: actor,
    p_eligible: input.eligible,
    p_audience: [...new Set([...input.audience, ...(input.publicMatching ? ["festival"] : [])])],
  };
  let { error } = await serviceDb().rpc("set_photo_discovery", { ...args, p_download: input.allowDownload });
  // The older private-pilot RPC has no download parameter. Preserve its preview-only access.
  if (error?.code === "PGRST202") ({ error } = await serviceDb().rpc("set_photo_discovery", args));
  if (error?.code === "P0002") throw errors.notFound("Photo");
  if (error?.code === "22023") throw errors.conflict("Photo must be approved and completely processed.");
  if (error) throw errors.dependencyUnavailable("Could not set discovery policy.", error);
  if (input.eligible)
    await jobs().enqueue({
      type: "photo.faces.index",
      payload: { photoId },
      festivalId,
      correlationId,
      idempotencyKey: `${photoId}:${correlationId}`,
    });
  return { photoId, eligible: input.eligible };
}
