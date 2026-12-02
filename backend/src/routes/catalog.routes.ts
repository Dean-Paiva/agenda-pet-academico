import { Router } from "express";

import {
  listCustomers,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  listPets,
  listServices,
} from "../controllers/catalog.controller.js";
import { requireAppAccess } from "../middleware/require-app-access.js";

export const catalogRouter = Router();

catalogRouter.use(requireAppAccess);
catalogRouter.get("/customers", listCustomers);
catalogRouter.post("/customers", createCustomer);
catalogRouter.put("/customers/:id", updateCustomer);
catalogRouter.delete("/customers/:id", deleteCustomer);
catalogRouter.get("/pets", listPets);
catalogRouter.get("/services", listServices);
