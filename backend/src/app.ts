import cors from "cors";
import express from "express";
import helmet from "helmet";

import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { apiRouter } from "./routes/index.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    allowedHeaders: ["Content-Type", "X-App-Key"],
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Origem não autorizada pelo CORS."));
    },
  }),
);
app.use(express.json({ limit: "32kb" }));

app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "pet-shop-quilate-api" });
});
app.use("/api", apiRouter);
app.use((_request, response) => {
  response.status(404).json({ message: "Rota não encontrada." });
});
app.use(errorHandler);
