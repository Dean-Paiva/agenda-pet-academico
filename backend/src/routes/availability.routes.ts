import { Router } from "express";

import {
  createAvailabilityBlock,
  deleteAvailabilityBlock,
  listAvailabilityBlocks,
} from "../controllers/availability.controller.js";
import { requireAppAccess } from "../middleware/require-app-access.js";

export const availabilityRouter = Router();

availabilityRouter.use(requireAppAccess);
availabilityRouter.get("/", listAvailabilityBlocks);
availabilityRouter.post("/", createAvailabilityBlock);
availabilityRouter.delete("/:id", deleteAvailabilityBlock);
