import { faceIndexJob, faceMaintenanceJob, faceSearchJob } from "@/modules/face-recognition/jobs";
import { brandExportJob } from "@/modules/brand-analytics/jobs";
import { challengeMaintenance, submissionProcessJob } from "@/modules/challenges/jobs";
import { photoProcessJob } from "@/modules/photos/jobs";
import { platformMaintenance } from "./maintenance";

/**
 * Every Inngest function served by /api/inngest. Modules register their functions here
 * (photos, faces, artists, challenges, rewards, exports) as they are implemented.
 */
export const jobFunctions = [
  platformMaintenance,
  photoProcessJob,
  faceIndexJob,
  faceMaintenanceJob,
  faceSearchJob,
  submissionProcessJob,
  challengeMaintenance,
  brandExportJob,
];
