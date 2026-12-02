import { Router } from "express";

import {
  createAppointment,
  deleteAppointment,
  listAppointments,
  rescheduleAppointment,
  updateAppointmentStatus,
  updateAppointment,
} from "../controllers/appointment.controller.js";
import { requireAppAccess } from "../middleware/require-app-access.js";

export const appointmentsRouter = Router();

appointmentsRouter.use(requireAppAccess);
appointmentsRouter.get("/", listAppointments);
appointmentsRouter.post("/", createAppointment);
appointmentsRouter.put("/:id", updateAppointment);
appointmentsRouter.patch("/:id/status", updateAppointmentStatus);
appointmentsRouter.patch("/:id/reschedule", rescheduleAppointment);
appointmentsRouter.delete("/:id", deleteAppointment);
