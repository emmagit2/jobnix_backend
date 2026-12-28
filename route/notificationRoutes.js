 import express from "express";
import requireAuth from "../middleware/requireAuth.js";
import requireBusinessAccount from "../middleware/requireBusinessAccount.js";
import setAccount from "../middleware/setAccount.js";
import * as ctrl from "../controllers/notificationController.js";

const router = express.Router();
const signedIn = [requireAuth, setAccount];

// Preferences: businesses only
router.get("/preferences", requireAuth, requireBusinessAccount, ctrl.getPreferences);
router.put("/preferences", requireAuth, requireBusinessAccount, ctrl.savePreferences);

// Bell icon: everyone
router.get("/", signedIn, ctrl.listNotifications);
router.patch("/read-all", signedIn, ctrl.markAllAsRead);
router.patch("/:id/read", signedIn, ctrl.markAsRead);
router.delete("/:id", signedIn, ctrl.deleteNotification);

// Push: everyone
router.get("/push/vapid-public-key", ctrl.getVapidPublicKey);
router.post("/push/subscribe", signedIn, ctrl.subscribePush);
router.post("/push/unsubscribe", signedIn, ctrl.unsubscribePush);

export default router;