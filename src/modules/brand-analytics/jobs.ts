import { NonRetriableError } from "inngest";
import { inngest } from "@/infrastructure/jobs/client";
import { AppError } from "@/shared/errors/app-error";
import { buildExport, markExportFailed } from "./analytics.service";

/** STAT-08/09 — `brand.export`: builds a CSV report or photo ZIP in the private exports bucket. */
export const brandExportJob = inngest.createFunction(
  {
    id: "brand-export",
    retries: 3,
    concurrency: [{ limit: 2 }],
    triggers: [{ event: "brand.export" }],
    onFailure: async ({ event }) => {
      const original = (event.data as { event?: { data?: { exportId?: unknown } } }).event;
      const id = original?.data?.exportId;
      if (typeof id === "string") await markExportFailed(id);
    },
  },
  async ({ event, step }) => {
    const data = event.data as { exportId?: unknown };
    if (typeof data.exportId !== "string") throw new NonRetriableError("exportId missing");
    const exportId = data.exportId;
    return step.run("build-export", async () => {
      try {
        return await buildExport(exportId);
      } catch (err) {
        if (err instanceof AppError && err.code === "NOT_FOUND") throw new NonRetriableError(err.message);
        throw err;
      }
    });
  },
);
