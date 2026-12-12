import { z } from "zod";
import { festivalQr } from "@/modules/festivals/festivals.service";
import { withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

const query = z.object({ format: z.enum(["svg", "png"]).default("svg") });

/** FEST-06 — QR code for the public festival page. */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  const { format } = readQuery(req, query);
  const qr = await festivalQr(festivalId, format);
  return new Response(qr.body, {
    status: 200,
    headers: {
      "content-type": qr.contentType,
      "cache-control": "private, max-age=300",
      "content-disposition": `inline; filename="festival-qr.${format}"`,
    },
  });
});
