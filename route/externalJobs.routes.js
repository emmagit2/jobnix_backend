
import express from "express";
import adminCheck from "../middleware/adminCheck.js";

import {
  listExternalJobs,
  getExternalJobStats,
  getExternalJob,
  processExternalJob,
  updateExternalJob,
  approveAndPublishExternalJob,
  rejectExternalJob,
} from "../controllers/externalJobs.controller.js";

const router = express.Router();

// All external-job management endpoints require an admin.
router.use(adminCheck);

// Statistics must be registered before /:id.
router.get("/stats", getExternalJobStats);

router.get("/", listExternalJobs);
router.get("/:id", getExternalJob);

router.post("/:id/process-ai", processExternalJob);
router.put("/:id", updateExternalJob);

router.post("/:id/approve", approveAndPublishExternalJob);
router.post("/:id/reject", rejectExternalJob);

export default router;
