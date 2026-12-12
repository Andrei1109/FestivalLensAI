import { listTemplates } from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** CHALL-03 — predefined templates (public reference data). */
export const GET = withHandler(async () => json({ items: await listTemplates() }));
