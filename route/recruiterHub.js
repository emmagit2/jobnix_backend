 // routes/recruiterHub.js
//
// Mount alongside your existing recruiter-view routes. No requireAuth —
// access is controlled by the Bearer access_token (email-scoped), same
// pattern as routes/recruiterViewMessages.js.
//
// Needs:  npm install express-rate-limit@7
// express.json() must run before this router, so the limits can read the email.

import express from "express";
import rateLimit from "express-rate-limit";
import {
  requestHubCode,
  verifyHubCode,
  listHubJobs,
  listHubApplications,
  listHubConversations,
  getHubThread,
  replyHub,
  startHubConversation,
} from "../controllers/recruiterHub.controller.js";

const router = express.Router();

const WINDOW_MS = 15 * 60 * 1000;

const byEmail = (req) => String(req.body?.email || "").trim().toLowerCase() || "no-email";

const limiter = ({ limit, message, ...options }) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message },
    ...options,
  });

const REQUEST_MESSAGE = "Too many code requests. Please wait 15 minutes and try again.";
const GUESS_MESSAGE = "Too many attempts. Please wait 15 minutes and try again.";

// Code requests: limited per visitor (IP address) and per email
const requestLimits = [
  limiter({ limit: 10, message: REQUEST_MESSAGE }),
  limiter({ limit: 3, message: REQUEST_MESSAGE, keyGenerator: byEmail }),
];

// Code checks: only failed ones count. The email limit still applies
// when someone guesses from many IP addresses.
const verifyLimits = [
  limiter({ limit: 20, message: GUESS_MESSAGE, skipSuccessfulRequests: true }),
  limiter({ limit: 5, message: GUESS_MESSAGE, keyGenerator: byEmail, skipSuccessfulRequests: true }),
];

router.post("/recruiter-hub/request-code", requestLimits, requestHubCode);
router.post("/recruiter-hub/verify-code", verifyLimits, verifyHubCode);
router.get("/recruiter-hub/jobs", listHubJobs);
router.get("/recruiter-hub/jobs/:jobId/applications", listHubApplications);
router.get("/recruiter-hub/conversations", listHubConversations);
router.get("/recruiter-hub/conversations/:conversationId/thread", getHubThread);
router.post("/recruiter-hub/conversations/:conversationId/reply", replyHub);
router.post("/recruiter-hub/conversations/start", startHubConversation);

export default router;    