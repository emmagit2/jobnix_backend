 import express from "express";
import {
  getJobs,
  getJobCounts,
  getJobById,
  createJob,
  updateJob,
  deleteJob,
  toggleFeaturedJob,
  incrementJobView,
  incrementJobClick,
  applyToJob,
  getMyJobs,
  getJobStats,
  getJobApplicants,
  submitInformalJob,
  updateInformalJob,
  deleteInformalJob,
  getPendingJobs,
  approveJob,
  rejectJob,
  getMyInformalApplicants,
  updateApplicantStatus,
  openApplicantChat,
  getMyInformalJobsAnalytics,
  applyByEmail,
  saveMyCv,
  saveAdminDraft,
  getAdminDrafts,
  getAdminDraftById,
  publishAdminDraft,
  deleteAdminDraft,
} from "../controllers/jobController.js";
// Job seeker applies to an informal job on Jobnix; business takes an informal job down.
import {
  applyToInformalJob,
  getMyInformalApplications,
  setInformalJobTakenDown,
  previewDescription, // NEW
} from "../controllers/informalJobs.controller.js";
// AI job assistant: an informal business chats to post a job (job 1 free, job 2 paid, job 3 needs verification).
import {
  chatWithAssistant,
  confirmChatJob,
  getChatStatus,
  requireCanPostJob,
  sendAgentMessage,
  verifyChatPayment,
} from "../controllers/webAIChat.controller.js";
// Visitor chat (no login): search workers and start sign-up only.
import { chatAsVisitor } from "../controllers/publicAIChat.controller.js";
import adminCheck from "../middleware/adminCheck.js";
import requireAuth from "../middleware/requireAuth.js";
import requireBusinessAccount from "../middleware/requireBusinessAccount.js";

const router = express.Router();
const business = [requireAuth, requireBusinessAccount];

// =============================
// PUBLIC / BUSINESS ROUTES
// =============================
// Single-segment paths MUST all be registered before the generic "/:id" below,
// otherwise Express treats "mine", "drafts", "counts"... as a job id.

router.get("/mine", business, getMyJobs);
router.get("/counts", getJobCounts);
router.get("/my-informal-applications", requireAuth, getMyInformalApplications);

// Business dashboard: applicants and analytics for MY informal jobs.
router.get("/applicants", business, getMyInformalApplicants);
router.patch("/applicants/:applicationId/status", business, updateApplicantStatus);
router.post("/applicants/:applicationId/chat", business, openApplicantChat);
router.get("/analytics", business, getMyInformalJobsAnalytics);

// Informal jobs: preview, submit, edit, delete, take down.
router.post("/informal/preview-description", business, previewDescription); // NEW
router.post("/informal", [requireAuth, requireBusinessAccount, requireCanPostJob], submitInformalJob);
router.patch("/informal/:id", business, updateInformalJob);
router.delete("/informal/:id", business, deleteInformalJob);
router.patch("/informal/:id/takedown", business, setInformalJobTakenDown);

// AI job assistant.
router.post("/ai-chat/public", chatAsVisitor); // NO login on purpose
router.get("/ai-chat/status", business, getChatStatus);
router.post("/ai-chat", business, chatWithAssistant);
router.post("/ai-chat/confirm", business, confirmChatJob);
router.get("/ai-chat/payment/verify", business, verifyChatPayment);
router.post("/ai-chat/message/send", business, sendAgentMessage);

// Job seeker: apply to an informal job.
router.post("/informal/:id/apply", requireAuth, applyToInformalJob);

// Admin queue: informal jobs that are paid and awaiting review.
router.get("/pending", requireAuth, adminCheck, getPendingJobs);

// Admin drafts. MUST come before any "/:id" route.
router.post("/drafts",             requireAuth, adminCheck, saveAdminDraft);
router.get("/drafts",              requireAuth, adminCheck, getAdminDrafts);
router.get("/drafts/:id",          requireAuth, adminCheck, getAdminDraftById);
router.post("/drafts/:id/publish", requireAuth, adminCheck, publishAdminDraft);
router.delete("/drafts/:id",       requireAuth, adminCheck, deleteAdminDraft);

router.get("/", getJobs);

router.get("/:id/view", incrementJobView); // when job detail page loads
router.post("/:id/click", incrementJobClick); // when "Apply" is clicked

router.post("/:id/apply", requireAuth, applyToJob);
router.post("/:id/apply-email", requireAuth, applyByEmail);
router.post("/my-cv", requireAuth, saveMyCv);

router.get("/:id/stats", business, getJobStats);
router.get("/:id/applicants", business, getJobApplicants);

// Payment confirmation is handled by the payments routes, not here.

// Generic "/:id" LAST among single-segment GETs.
router.get("/:id", getJobById);

// =============================
// ADMIN ROUTES
// =============================
router.post("/", adminCheck, createJob);
router.put("/:id", adminCheck, updateJob);
router.delete("/:id", adminCheck, deleteJob);
router.patch("/:id/featured", adminCheck, toggleFeaturedJob);
router.patch("/:id/approve", requireAuth, adminCheck, approveJob);
router.patch("/:id/reject", requireAuth, adminCheck, rejectJob);

export default router;