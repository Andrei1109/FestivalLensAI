import { exportSchema, listExports, requestExport } from "@/modules/brand-analytics/analytics.service";
import { brandContext, MANAGERS } from "@/modules/brands/access";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId } = await brandContext(req, params.brandId, MANAGERS);
  return json({ items: await listExports(brandId) });
});

/** STAT-08/09 — async CSV report or photo ZIP (202; poll GET /exports/{id}). */
export const POST = withHandler<{ brandId: string }>(async (req, { params, correlationId }) => {
  const { brandId, user } = await brandContext(req, params.brandId, MANAGERS);
  const input = await readJson(req, exportSchema);
  return json(await requestExport(brandId, user.userId, input, correlationId), { status: 202 });
});
