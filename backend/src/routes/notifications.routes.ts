import { Router } from "express";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerPushDevice,
} from "../controllers/notifications.controller.js";
import { requireAppAccess } from "../middleware/require-app-access.js";

export const notificationsRouter = Router();
notificationsRouter.use(requireAppAccess);
notificationsRouter.post("/devices", registerPushDevice);
notificationsRouter.get("/", listNotifications);
notificationsRouter.patch("/read-all", markAllNotificationsRead);
notificationsRouter.patch("/:id/read", markNotificationRead);
