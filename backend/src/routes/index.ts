import { Router } from "express";

import { appointmentsRouter } from "./appointments.routes.js";
import { catalogRouter } from "./catalog.routes.js";
import { availabilityRouter } from "./availability.routes.js";
import { notificationsRouter } from "./notifications.routes.js";

export const apiRouter = Router();

apiRouter.use("/appointments", appointmentsRouter);
apiRouter.use("/availability-blocks", availabilityRouter);
apiRouter.use("/notifications", notificationsRouter);
apiRouter.use("/", catalogRouter);
